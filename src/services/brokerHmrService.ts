import {
  BrokerHmrProfileId,
  BrokerHmrRuleProfile,
  BrokerHmrSeverity,
  BrokerHmrStatus,
  BrokerHmrWindowInfo,
  BrokerSpreadInfo,
  EconomicEvent,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  SymbolInfo,
} from '../types';
import { getPairCountryMapping } from './economicCalendarService';
import { calculateOrderRequiredMargin, normalizeBacktestCurrency } from '../utils/marginMath';
import { resolveBrokerPipUnitInfo } from '../utils/formatters';

/**
 * Institutional Broker HMR (Higher Margin Requirements) Rule Profiles.
 * Encodes real-world margin/leverage restriction policies across major MT4/MT5 brokers.
 */
export const BROKER_HMR_PROFILES: Record<BrokerHmrProfileId, BrokerHmrRuleProfile> = {
  exness: {
    id: 'exness',
    displayName: 'Exness',
    tierLabel: 'News & Weekend HMR',
    supportsNewsHmr: true,
    newsBeforeMinutes: 15,
    newsAfterMinutes: 5,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 180, // 3 jam sebelum tutup pasar Jumat
    weekendAfterMinutes: 60, // 1 jam setelah buka pasar Minggu/Senin
    supportsDailyBreakHmr: true,
    dailyBreakBeforeMinutes: 15,
    dailyBreakAfterMinutes: 15,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 200,
    cryptoExempt: true,
    policySummaryId:
      'Exness membatasi leverage maks 1:200 mulai 15 menit sebelum hingga 5 menit setelah berita berdampak tinggi, serta 3 jam sebelum penutupan pasar akhir pekan hingga 1 jam setelah pembukaan.',
  },
  hfm: {
    id: 'hfm',
    displayName: 'HF Markets (HFM)',
    tierLabel: 'News & Weekend HMR',
    supportsNewsHmr: true,
    newsBeforeMinutes: 15,
    newsAfterMinutes: 15,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 100,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'HF Markets menerapkan HMR (maks 1:200 FX, 1:100 Emas/Indeks) selama 15 menit sebelum & sesudah berita berdampak tinggi serta 1 jam menjelang penutupan pasar akhir pekan.',
  },
  fxtm: {
    id: 'fxtm',
    displayName: 'FXTM (ForexTime)',
    tierLabel: 'News & Pre-Weekend HMR',
    supportsNewsHmr: true,
    newsBeforeMinutes: 15,
    newsAfterMinutes: 5,
    newsTier1Only: true,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 100,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'FXTM menerapkan pembatasan leverage sementara (1:100–1:200) 15 menit pra-berita Tier-1 serta 1 jam sebelum penutupan pasar akhir pekan.',
  },
  justmarkets: {
    id: 'justmarkets',
    displayName: 'JustMarkets',
    tierLabel: 'News & Weekend HMR',
    supportsNewsHmr: true,
    newsBeforeMinutes: 15,
    newsAfterMinutes: 5,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 120,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'JustMarkets membatasi leverage maks 1:200 mulai 15 menit sebelum berita penting hingga 5 menit sesudahnya, dan 2 jam sebelum tutup pasar Jumat.',
  },
  fbs: {
    id: 'fbs',
    displayName: 'FBS',
    tierLabel: 'Weekend & Holiday HMR',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 180,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'FBS menurunkan batas leverage maksimal ke 1:200 pada 3 jam terakhir sebelum tutup pasar akhir pekan hingga 1 jam setelah pasar dibuka.',
  },
  octa: {
    id: 'octa',
    displayName: 'Octa (OctaFX)',
    tierLabel: 'Pre-Weekend Margin Mode',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'Octa membatasi leverage maks 1:200 selama 1 jam terakhir sebelum penutupan pasar Jumat hingga 1 jam pasca-pembukaan Senin.',
  },
  roboforex: {
    id: 'roboforex',
    displayName: 'RoboForex',
    tierLabel: 'Pre-Weekend & Dynamic Margin',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 120,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'RoboForex menerapkan penyesuaian margin akhir pekan (maks 1:200) selama 2 jam sebelum tutup pasar Jumat pada akun ber-leverage tinggi.',
  },
  xm: {
    id: 'xm',
    displayName: 'XM Global',
    tierLabel: 'Dynamic & Tier-1 Event HMR',
    supportsNewsHmr: true,
    newsBeforeMinutes: 30,
    newsAfterMinutes: 15,
    newsTier1Only: true,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 120,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'XM Global menerapkan margin dinamis serta potensi kenaikan margin (maks 1:200) menjelang penutupan akhir pekan dan rilis keputusan suku bunga / NFP / CPI utama.',
  },
  icmarkets: {
    id: 'icmarkets',
    displayName: 'IC Markets',
    tierLabel: 'ECN Dynamic Tiering',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'IC Markets umumnya tidak memotong leverage 15 menit pra-berita pada akun standar, namun menerapkan penyesuaian margin pra-akhir pekan dan pelebaran spread ECN saat berita.',
  },
  pepperstone: {
    id: 'pepperstone',
    displayName: 'Pepperstone',
    tierLabel: 'ECN Tiered Margin',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 30,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 100,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'Pepperstone menggunakan margin bertingkat berdasarkan ukuran posisi & volatilitas ekstrem serta penyesuaian margin menjelang penutupan akhir pekan.',
  },
  tickmill: {
    id: 'tickmill',
    displayName: 'Tickmill',
    tierLabel: 'ECN & Pre-Weekend Margin',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 30,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 100,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'Tickmill menerapkan margin dinamis pada rilis ekstrem & pembatasan leverage pra-akhir pekan untuk akun ber-leverage di atas 1:200.',
  },
  vantage: {
    id: 'vantage',
    displayName: 'Vantage Markets',
    tierLabel: 'Dynamic Tier & Weekend HMR',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'Vantage menerapkan leverage dinamis berbasis ekuitas/eksposur serta penyesuaian margin menjelang tutup pasar akhir pekan.',
  },
  eightcap: {
    id: 'eightcap',
    displayName: 'Eightcap',
    tierLabel: 'ECN & Pre-Weekend Margin',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 30,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 100,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'Eightcap menjaga leverage tetap stabil pada berita rutin dan memantau batas margin pra-akhir pekan serta pelebaran spread likuiditas.',
  },
  avatrade: {
    id: 'avatrade',
    displayName: 'AvaTrade',
    tierLabel: 'Fixed Tier Margin',
    supportsNewsHmr: false,
    newsBeforeMinutes: 0,
    newsAfterMinutes: 0,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 60,
    weekendAfterMinutes: 30,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'AvaTrade memakai batas leverage regulasi tetap (1:30–1:400) tanpa pemotongan mendadak 15 menit pra-berita, dengan proteksi rollover akhir pekan.',
  },
  generic: {
    id: 'generic',
    displayName: 'Broker MT4/MT5',
    tierLabel: 'Deteksi Adaptif & Telemetri',
    supportsNewsHmr: true,
    newsBeforeMinutes: 15,
    newsAfterMinutes: 5,
    newsTier1Only: true,
    supportsWeekendHmr: true,
    weekendBeforeMinutes: 120,
    weekendAfterMinutes: 60,
    supportsDailyBreakHmr: false,
    dailyBreakBeforeMinutes: 0,
    dailyBreakAfterMinutes: 0,
    hmrMaxLeverage: 200,
    metalsHmrMaxLeverage: 200,
    indicesHmrMaxLeverage: 100,
    cryptoExempt: true,
    policySummaryId:
      'Pemantauan adaptif HMR: menggabungkan jendela berita Tier-1, penutupan akhir pekan, rasio margin aktual broker, dan lonjakan spread live.',
  },
};

const TIER1_MACRO_REGEX =
  /non[- ]?farm|nfp|payroll|interest rate|rate decision|fomc|fed\b|cpi\b|consumer price|pce\b|gdp\b|ecb|boe|boj|rba|rbnz|snb|boc|unemployment|employment change|retail sales|ppi\b|ism\b|pmi\b|powell|lagarde|bailey/i;

const CRYPTO_CODE_REGEX =
  /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|AVAX|TON|LTC|LINK|DOT|MATIC|TRX|SHIB|PEPE|BCH|UNI|ATOM|SUI|ARB|OP)/i;

const METAL_CODE_REGEX = /^(XAU|XAG|XPT|XPD|GOLD|SILVER)/i;
const ENERGY_CODE_REGEX = /^(USOIL|UKOIL|WTI|BRENT|NGAS|XTI|XBR|OIL)/i;
const INDEX_CODE_REGEX =
  /^(US30|DJ30|US100|USTEC|NAS100|NDX|US500|SPX|SP500|DE40|GER40|DAX|UK100|FTSE|JP225|NI225|HK50|AUS200|FR40|EU50)/i;

export function detectBrokerHmrProfile(
  session: Pick<JournalAccountSession, 'brokerName' | 'companyName' | 'serverName' | 'host'> | null,
  summary?: Pick<JournalAccountSummary, 'companyName'> | null
): BrokerHmrRuleProfile {
  const haystack = [
    session?.brokerName,
    session?.companyName,
    summary?.companyName,
    session?.serverName,
    session?.host,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!haystack) return BROKER_HMR_PROFILES.generic;
  if (/exness/.test(haystack)) return BROKER_HMR_PROFILES.exness;
  if (/hf\s*markets|hfm|hotforex/.test(haystack)) return BROKER_HMR_PROFILES.hfm;
  if (/fxtm|forextime/.test(haystack)) return BROKER_HMR_PROFILES.fxtm;
  if (/justmarkets|justforex/.test(haystack)) return BROKER_HMR_PROFILES.justmarkets;
  if (/\bfbs\b|fbs-/.test(haystack)) return BROKER_HMR_PROFILES.fbs;
  if (/octafx|\bocta\b|octamarkets/.test(haystack)) return BROKER_HMR_PROFILES.octa;
  if (/roboforex|robomarkets/.test(haystack)) return BROKER_HMR_PROFILES.roboforex;
  if (/xmglobal|xm\.com|trading\s*point|\bxm\s*[-]|\bxm\b/.test(haystack))
    return BROKER_HMR_PROFILES.xm;
  if (/ic\s*markets|icmarkets/.test(haystack)) return BROKER_HMR_PROFILES.icmarkets;
  if (/pepperstone/.test(haystack)) return BROKER_HMR_PROFILES.pepperstone;
  if (/tickmill/.test(haystack)) return BROKER_HMR_PROFILES.tickmill;
  if (/vantage/.test(haystack)) return BROKER_HMR_PROFILES.vantage;
  if (/eightcap/.test(haystack)) return BROKER_HMR_PROFILES.eightcap;
  if (/avatrade|ava\s*trade/.test(haystack)) return BROKER_HMR_PROFILES.avatrade;

  return BROKER_HMR_PROFILES.generic;
}

/**
 * Computes whether US Daylight Saving Time (EDT, UTC-4) is active at the given UTC epoch seconds.
 * US DST begins 2nd Sunday of March at 07:00 UTC and ends 1st Sunday of November at 06:00 UTC.
 */
function isUsDstActive(epochSec: number): boolean {
  const d = new Date(epochSec * 1000);
  const year = d.getUTCFullYear();
  const marchFirst = new Date(Date.UTC(year, 2, 1, 7, 0, 0));
  const marchFirstDay = marchFirst.getUTCDay();
  const secondSundayMarchDate = 1 + ((7 - marchFirstDay) % 7) + 7;
  const dstStartSec = Math.floor(Date.UTC(year, 2, secondSundayMarchDate, 7, 0, 0) / 1000);

  const novFirst = new Date(Date.UTC(year, 10, 1, 6, 0, 0));
  const novFirstDay = novFirst.getUTCDay();
  const firstSundayNovDate = 1 + ((7 - novFirstDay) % 7);
  const dstEndSec = Math.floor(Date.UTC(year, 10, firstSundayNovDate, 6, 0, 0) / 1000);

  return epochSec >= dstStartSec && epochSec < dstEndSec;
}

/**
 * Returns the nearest relevant Weekend HMR window (active or upcoming) in UTC seconds.
 * Forex & Metals close Friday 21:00 UTC (DST) / 22:00 UTC (Std) and open Sunday 21:00 UTC (DST) / 22:00 UTC (Std).
 */
export function getWeekendHmrWindowSec(
  nowSec: number,
  beforeMinutes: number,
  afterMinutes: number
): { startAtSec: number; endAtSec: number; fridayCloseSec: number; sundayOpenSec: number } {
  const d = new Date(nowSec * 1000);
  const utcDay = d.getUTCDay(); // 0=Sun .. 5=Fri, 6=Sat

  // Anchor to the Friday of the current/relevant market week
  // If Sunday before market open + afterMinutes, use the previous Friday
  const startOfTodayUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0);
  let daysToFriday = 5 - utcDay;
  if (utcDay === 6) daysToFriday = -1;
  if (utcDay === 0) daysToFriday = -2;

  const buildWindowForFridayOffset = (friOffsetDays: number) => {
    const fridayMidnightSec = Math.floor(startOfTodayUtc / 1000) + friOffsetDays * 86400;
    const closeHourUtc = isUsDstActive(fridayMidnightSec + 20 * 3600) ? 21 : 22;
    const fridayCloseSec = fridayMidnightSec + closeHourUtc * 3600;
    const sundayMidnightSec = fridayMidnightSec + 2 * 86400;
    const openHourUtc = isUsDstActive(sundayMidnightSec + 20 * 3600) ? 21 : 22;
    const sundayOpenSec = sundayMidnightSec + openHourUtc * 3600;
    return {
      startAtSec: fridayCloseSec - beforeMinutes * 60,
      endAtSec: sundayOpenSec + afterMinutes * 60,
      fridayCloseSec,
      sundayOpenSec,
    };
  };

  const currentWeekWin = buildWindowForFridayOffset(daysToFriday);
  if (nowSec <= currentWeekWin.endAtSec) {
    return currentWeekWin;
  }
  return buildWindowForFridayOffset(daysToFriday + 7);
}

/**
 * Returns the daily rollover break HMR window (applicable to Metals/Indices/Energies on Mon-Thu).
 * Daily break occurs around 21:00-22:00 UTC (DST) or 22:00-23:00 UTC (Std).
 */
function getDailyRolloverHmrWindowSec(
  nowSec: number,
  beforeMinutes: number,
  afterMinutes: number
): { startAtSec: number; endAtSec: number } | null {
  const d = new Date(nowSec * 1000);
  const utcDay = d.getUTCDay();
  if (utcDay === 5 || utcDay === 6) return null; // Covered by Friday weekend close

  const startOfTodayUtcSec = Math.floor(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0) / 1000
  );
  const closeHour = isUsDstActive(nowSec) ? 21 : 22;
  const breakStartSec = startOfTodayUtcSec + closeHour * 3600;
  const breakEndSec = breakStartSec + 3600; // 1h rollover window max

  // On Sunday, only look at Monday's rollover if past Sunday open
  if (utcDay === 0) {
    const monBreakStart = startOfTodayUtcSec + 86400 + closeHour * 3600;
    return {
      startAtSec: monBreakStart - beforeMinutes * 60,
      endAtSec: monBreakStart + 3600 + afterMinutes * 60,
    };
  }

  const win = {
    startAtSec: breakStartSec - beforeMinutes * 60,
    endAtSec: breakEndSec + afterMinutes * 60,
  };
  if (nowSec <= win.endAtSec) {
    return win;
  }
  if (utcDay === 4) return null; // Tomorrow is Friday (Weekend HMR)
  const nextDayBreak = breakStartSec + 86400;
  return {
    startAtSec: nextDayBreak - beforeMinutes * 60,
    endAtSec: nextDayBreak + 3600 + afterMinutes * 60,
  };
}

export function formatHmrCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) return `${safe}d`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins < 60) {
    return secs > 0 && mins < 15 ? `${mins}m ${secs}d` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours}j ${remMins}m` : `${hours}j`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}h ${remHours}j` : `${days}h`;
}

function classifyInstrumentForHmr(symbolCode: string, category?: string): {
  kind: 'crypto' | 'metal' | 'energy' | 'index' | 'forex';
  label: string;
} {
  const clean = (symbolCode || '')
    .toUpperCase()
    .replace(/^FX_IDC:|^OANDA:|^BINANCE:|^FOREX:|^TVC:|^FX:|^ICEUS:/, '')
    .replace(/[^A-Z0-9]/g, '');

  if (category === 'crypto' || CRYPTO_CODE_REGEX.test(clean)) {
    return { kind: 'crypto', label: 'Kripto' };
  }
  if (METAL_CODE_REGEX.test(clean)) {
    return { kind: 'metal', label: 'Logam Mulia' };
  }
  if (ENERGY_CODE_REGEX.test(clean)) {
    return { kind: 'energy', label: 'Energi' };
  }
  if (category === 'index' || INDEX_CODE_REGEX.test(clean)) {
    return { kind: 'index', label: 'Indeks' };
  }
  return { kind: 'forex', label: 'Forex' };
}

const MAJOR_FOREX_SET = new Set([
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'USDCHF',
  'USDCAD',
  'AUDUSD',
  'NZDUSD',
]);

function resolveInstitutionalNormalSpreadPips(
  kind: 'crypto' | 'metal' | 'energy' | 'index' | 'forex',
  symbolCode: string
): number {
  const clean = (symbolCode || '')
    .toUpperCase()
    .replace(/^FX_IDC:|^OANDA:|^BINANCE:|^FOREX:|^TVC:|^FX:|^ICEUS:/, '')
    .replace(/[._#+-](PRO|RAW|ECN|STD|CENT|MINI|MICRO|FX|CASH|SPOT|CFD|M|C|I|R|P)$/i, '')
    .replace(/^([A-Z]{6})(?:C|M|I|R|P|ECN|PRO|RAW|CENT|STD)$/i, '$1')
    .replace(/[^A-Z0-9]/g, '');

  switch (kind) {
    case 'forex':
      return MAJOR_FOREX_SET.has(clean.slice(0, 6)) ? 1.5 : 2.6;
    case 'metal':
      return clean.includes('XAG') || clean.includes('SILVER') ? 3.5 : 3.2;
    case 'energy':
      return 4.5;
    case 'index':
      return 4.0;
    case 'crypto':
      return 18.0;
  }
}

export interface EvaluateBrokerHmrInput {
  session: JournalAccountSession | null;
  summary: JournalAccountSummary | null;
  openTrades?: JournalTrade[];
  currentSymbol: SymbolInfo;
  economicEvents: EconomicEvent[];
  brokerSpread?: BrokerSpreadInfo | null;
  nowSec?: number;
}

export function evaluateBrokerHmrStatus(input: EvaluateBrokerHmrInput): BrokerHmrStatus | null {
  const {
    session,
    summary,
    openTrades = [],
    currentSymbol,
    economicEvents,
    brokerSpread = null,
    nowSec = Math.floor(Date.now() / 1000),
  } = input;

  if (!session) return null;

  const profile = detectBrokerHmrProfile(session, summary);
  const brokerDetected = (
    summary?.companyName ||
    session.companyName ||
    session.brokerName ||
    profile.displayName
  ).trim();

  const symbolCode = (currentSymbol.brokerSymbol || currentSymbol.code || 'XAUUSD').trim();
  const inst = classifyInstrumentForHmr(symbolCode, currentSymbol.category);
  const accountLeverage =
    summary?.leverage && Number.isFinite(summary.leverage) && summary.leverage > 0
      ? Math.round(summary.leverage)
      : 100;

  let hmrCapLeverage = profile.hmrMaxLeverage;
  if (inst.kind === 'metal' && profile.metalsHmrMaxLeverage) {
    hmrCapLeverage = profile.metalsHmrMaxLeverage;
  } else if (inst.kind === 'index' && profile.indicesHmrMaxLeverage) {
    hmrCapLeverage = profile.indicesHmrMaxLeverage;
  }

  const instrumentExempt = inst.kind === 'crypto' && profile.cryptoExempt;
  const instrumentExemptReason = instrumentExempt
    ? `Instrumen ${inst.label} (${symbolCode}) menggunakan margin tetap 24/7 dan bebas HMR akhir pekan/berita pada ${profile.displayName}.`
    : undefined;

  // 1. Evaluate News HMR windows for relevant currencies/countries
  const pairMapping = getPairCountryMapping(symbolCode);
  const newsWindows: BrokerHmrWindowInfo[] = [];

  if (!instrumentExempt && profile.supportsNewsHmr && Array.isArray(economicEvents)) {
    for (const ev of economicEvents) {
      if (!ev || typeof ev.timestamp !== 'number' || ev.importance < 1) continue;
      const isPairMatch =
        pairMapping.countries.includes(ev.country) ||
        pairMapping.currencies.includes(ev.currency);
      if (!isPairMatch) continue;

      if (profile.newsTier1Only && !TIER1_MACRO_REGEX.test(ev.title || '')) {
        continue;
      }

      const startAtSec = ev.timestamp - profile.newsBeforeMinutes * 60;
      const endAtSec = ev.timestamp + profile.newsAfterMinutes * 60;
      if (endAtSec < nowSec) continue;
      if (startAtSec > nowSec + 48 * 3600) continue;

      newsWindows.push({
        source: 'news',
        label: `Berita ${ev.currency || ''} High-Impact`.trim(),
        detail: `${ev.title} (-${profile.newsBeforeMinutes}m s/d +${profile.newsAfterMinutes}m)`,
        startAtSec,
        endAtSec,
        eventTitle: ev.title,
        eventCurrency: ev.currency,
        eventTimestampSec: ev.timestamp,
      });
    }
    newsWindows.sort((a, b) => a.startAtSec - b.startAtSec);
  }

  const activeNewsWindow =
    newsWindows.find((w) => nowSec >= w.startAtSec && nowSec <= w.endAtSec) || null;
  const nextNewsWindow =
    newsWindows.find((w) => w.startAtSec > nowSec) || null;

  // 2. Evaluate Weekend HMR window
  let activeWeekendWindow: BrokerHmrWindowInfo | null = null;
  let nextWeekendWindow: BrokerHmrWindowInfo | null = null;
  if (!instrumentExempt && profile.supportsWeekendHmr) {
    const wk = getWeekendHmrWindowSec(
      nowSec,
      profile.weekendBeforeMinutes,
      profile.weekendAfterMinutes
    );
    const wkInfo: BrokerHmrWindowInfo = {
      source: 'weekend',
      label: 'HMR Akhir Pekan',
      detail: `Penutupan pasar Jumat (-${Math.round(profile.weekendBeforeMinutes / 60)}j s/d +${Math.round(profile.weekendAfterMinutes / 60)}j buka)`,
      startAtSec: wk.startAtSec,
      endAtSec: wk.endAtSec,
    };
    if (nowSec >= wk.startAtSec && nowSec <= wk.endAtSec) {
      activeWeekendWindow = wkInfo;
    } else if (wk.startAtSec > nowSec) {
      nextWeekendWindow = wkInfo;
    }
  }

  // 3. Evaluate Daily Rollover Break HMR (Metals / Indices / Energies on Exness, etc.)
  let activeRolloverWindow: BrokerHmrWindowInfo | null = null;
  let nextRolloverWindow: BrokerHmrWindowInfo | null = null;
  if (
    !instrumentExempt &&
    profile.supportsDailyBreakHmr &&
    (inst.kind === 'metal' || inst.kind === 'energy' || inst.kind === 'index')
  ) {
    const rb = getDailyRolloverHmrWindowSec(
      nowSec,
      profile.dailyBreakBeforeMinutes,
      profile.dailyBreakAfterMinutes
    );
    if (rb) {
      const rbInfo: BrokerHmrWindowInfo = {
        source: 'rollover',
        label: 'HMR Rollover Harian',
        detail: `Jeda likuiditas harian ${inst.label} (-${profile.dailyBreakBeforeMinutes}m s/d +${profile.dailyBreakAfterMinutes}m)`,
        startAtSec: rb.startAtSec,
        endAtSec: rb.endAtSec,
      };
      if (nowSec >= rb.startAtSec && nowSec <= rb.endAtSec) {
        activeRolloverWindow = rbInfo;
      } else if (rb.startAtSec > nowSec) {
        nextRolloverWindow = rbInfo;
      }
    }
  }

  // 4. Live Broker Telemetry Cross-Check (Actual Reported Margin vs Expected Standard Margin)
  const currency = normalizeBacktestCurrency(summary?.currency);
  let expectedStandardMargin: number | null = null;
  let observedMarginRatio: number | null = null;
  let liveMarginSpikeDetected = false;
  const reportedBrokerMargin =
    summary && typeof summary.margin === 'number' && Number.isFinite(summary.margin)
      ? summary.margin
      : null;

  if (openTrades.length > 0 && reportedBrokerMargin !== null && reportedBrokerMargin > 0) {
    let calc = 0;
    for (const tr of openTrades) {
      if (!tr || !tr.lots || !tr.openPrice) continue;
      calc += calculateOrderRequiredMargin(
        tr.symbol,
        tr.lots,
        tr.openPrice,
        accountLeverage,
        currency
      );
    }
    if (calc > 0.01) {
      expectedStandardMargin = Number(calc.toFixed(2));
      const ratio = reportedBrokerMargin / calc;
      observedMarginRatio = Number(ratio.toFixed(2));
      if (ratio >= 1.65 && accountLeverage > hmrCapLeverage) {
        liveMarginSpikeDetected = true;
      }
    }
  }

  // 5. Institutional Pip-Normalized Spread Widening Telemetry Check
  let wideSpreadDetected = false;
  if (brokerSpread && (brokerSpread.spreadPrice > 0 || brokerSpread.spreadPoints > 0)) {
    const safeDigits =
      typeof brokerSpread.digits === 'number' && Number.isFinite(brokerSpread.digits)
        ? Math.max(0, Math.min(8, Math.round(brokerSpread.digits)))
        : currentSymbol.decimals ?? 5;
    const pipInfo = resolveBrokerPipUnitInfo(safeDigits, brokerSpread.brokerSymbol || symbolCode, {
      point: brokerSpread.pointSize,
      tickSize: currentSymbol.tickSize,
      category: currentSymbol.category,
      referencePrice: brokerSpread.bid > 0 ? brokerSpread.bid : currentSymbol.defaultPrice,
    });
    const spreadPrice =
      brokerSpread.spreadPrice > 0
        ? brokerSpread.spreadPrice
        : brokerSpread.spreadPoints * pipInfo.pointSize;
    const spreadPips = pipInfo.pipSize > 0 ? spreadPrice / pipInfo.pipSize : 0;
    const normalPips = resolveInstitutionalNormalSpreadPips(inst.kind, symbolCode);
    if (spreadPips >= normalPips * 2.5) {
      wideSpreadDetected = true;
    }
  }

  // Combine Active & Next windows
  const activeWindow =
    activeNewsWindow ||
    activeWeekendWindow ||
    activeRolloverWindow ||
    (liveMarginSpikeDetected
      ? {
          source: 'live_margin' as const,
          label: 'Lonjakan Margin Live Broker',
          detail: `Margin terpakai broker ${observedMarginRatio?.toFixed(1)}× lebih tinggi dari standar 1:${accountLeverage}`,
          startAtSec: nowSec,
          endAtSec: nowSec + 900,
        }
      : null);

  const upcomingCandidates = [nextNewsWindow, nextWeekendWindow, nextRolloverWindow].filter(
    (w): w is BrokerHmrWindowInfo => Boolean(w)
  );
  upcomingCandidates.sort((a, b) => a.startAtSec - b.startAtSec);
  const nextWindow = upcomingCandidates[0] || null;

  const isHmrWindowNow = Boolean(activeWindow);
  const isLeverageAffected = !instrumentExempt && accountLeverage > hmrCapLeverage;
  const isAccountAffected = isLeverageAffected || liveMarginSpikeDetected;

  const effectiveLeverage = isLeverageAffected
    ? Math.min(accountLeverage, hmrCapLeverage)
    : accountLeverage;

  const marginMultiplier = liveMarginSpikeDetected && observedMarginRatio
    ? Math.max(1, Number(observedMarginRatio.toFixed(2)))
    : isLeverageAffected
      ? Number((accountLeverage / effectiveLeverage).toFixed(2))
      : 1;

  // Determine Severity & Countdown
  let severity: BrokerHmrSeverity = 'normal';
  let countdownSec: number | null = null;
  let countdownLabel = '';

  if (instrumentExempt) {
    severity = 'exempt';
  } else if (isHmrWindowNow) {
    if (isAccountAffected) {
      severity = 'active';
      countdownSec = activeWindow ? Math.max(0, activeWindow.endAtSec - nowSec) : null;
      countdownLabel = countdownSec !== null ? formatHmrCountdown(countdownSec) : 'Aktif';
    } else {
      // Broker is in HMR window, but trader's account leverage <= hmrCapLeverage (immune)
      severity = 'exempt';
      countdownSec = activeWindow ? Math.max(0, activeWindow.endAtSec - nowSec) : null;
      countdownLabel = countdownSec !== null ? formatHmrCountdown(countdownSec) : 'Kebal';
    }
  } else if (nextWindow) {
    const secsUntil = Math.max(0, nextWindow.startAtSec - nowSec);
    countdownSec = secsUntil;
    countdownLabel = formatHmrCountdown(secsUntil);
    if (!isAccountAffected) {
      severity = secsUntil <= 3600 ? 'exempt' : 'normal';
    } else if (secsUntil <= 3600) {
      severity = 'imminent';
    } else if (secsUntil <= 24 * 3600) {
      severity = 'upcoming';
    }
  }

  // Human-readable Indonesian Headline & Summary
  let headline = `Normal · Leverage 1:${accountLeverage}`;
  let summaryText = `${profile.displayName} dalam kondisi margin standar (1:${accountLeverage}).`;

  if (instrumentExempt) {
    headline = `Bebas HMR · ${inst.label}`;
    summaryText = instrumentExemptReason || `${symbolCode} tidak dikenai HMR.`;
  } else if (severity === 'active' && activeWindow) {
    headline = `HMR Aktif · Maks 1:${effectiveLeverage} (${marginMultiplier}× Margin)`;
    summaryText = `${activeWindow.label}: ${activeWindow.detail}. Kebutuhan margin naik ${marginMultiplier}× lipat.`;
  } else if (severity === 'exempt' && isHmrWindowNow && activeWindow) {
    headline = `Jendela HMR Aktif · Akun 1:${accountLeverage} Kebal`;
    summaryText = `${activeWindow.label} sedang berlangsung (batas 1:${hmrCapLeverage}), akun Anda memakai 1:${accountLeverage} sehingga margin tidak berubah.`;
  } else if (severity === 'imminent' && nextWindow) {
    headline = `HMR Dalam ${countdownLabel} · 1:${accountLeverage} → 1:${hmrCapLeverage}`;
    summaryText = `${nextWindow.label} (${nextWindow.detail}) akan membatasi leverage ke 1:${hmrCapLeverage} (${marginMultiplier}× margin).`;
  } else if (severity === 'upcoming' && nextWindow) {
    headline = `Terjadwal ${countdownLabel} · ${nextWindow.label}`;
    summaryText = `${nextWindow.detail}. Siapkan ketahanan margin karena leverage dapat dibatasi ke 1:${hmrCapLeverage}.`;
  } else if (severity === 'exempt' && nextWindow) {
    headline = `Akun 1:${accountLeverage} Kebal HMR`;
    summaryText = `Leverage akun Anda sudah ≤ batas HMR ${profile.displayName} (1:${hmrCapLeverage}).`;
  } else if (nextWindow) {
    summaryText = `Jadwal berikutnya: ${nextWindow.label} dalam ${formatHmrCountdown(nextWindow.startAtSec - nowSec)}.`;
  }

  return {
    brokerDetected,
    profile,
    symbolCode,
    instrumentCategory: inst.label,
    instrumentExempt,
    instrumentExemptReason,
    severity,
    isHmrWindowNow,
    isAccountAffected,
    accountLeverage,
    hmrCapLeverage,
    effectiveLeverage,
    marginMultiplier,
    activeWindow,
    nextWindow,
    nextNewsWindow,
    nextWeekendWindow,
    countdownSec,
    countdownLabel,
    liveMarginSpikeDetected,
    observedMarginRatio,
    expectedStandardMargin,
    reportedBrokerMargin,
    wideSpreadDetected,
    headline,
    summaryText,
    evaluatedAtSec: nowSec,
  };
}
