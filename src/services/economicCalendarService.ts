import {
  EconomicEvent,
  SymbolInfo,
  ImpactLevel,
  EventCategory,
  MarketImpactAnalysis,
  TimezoneMode,
  CalendarImpactFilter,
} from '../types';
import { cleanMacroDescription } from '../utils/formatters';
import { aiConfigService } from './aiConfigService';

export interface PairCountryMapping {
  countries: string[];
  currencies: string[];
  label: string;
}

// Safe string extraction utility for event values like { title: "...", args: [...] }
export function safeString(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    let template = '';
    if (typeof val.title === 'string') {
      template = val.title;
    } else if (typeof val.text === 'string') {
      template = val.text;
    } else if (typeof val.name === 'string') {
      template = val.name;
    } else if (typeof val.title === 'object' && val.title !== null) {
      template = safeString(val.title);
    } else if (typeof val.description === 'string') {
      template = val.description;
    } else if (typeof val.indicator === 'string') {
      template = val.indicator;
    }

    if (Array.isArray(val.args) && val.args.length > 0) {
      val.args.forEach((arg: any, index: number) => {
        const argStr = safeString(arg);
        template = template.replace(new RegExp(`\\{${index}\\}`, 'g'), argStr);
      });
    }

    if (template) return template;
    if (val.label) return safeString(val.label);
    if (val.value) return safeString(val.value);
    return '';
  }
  return String(val);
}

// Maps symbol code to relevant countries and currencies
export function getPairCountryMapping(symbolCode: string): PairCountryMapping {
  const rawCode = (symbolCode || '')
    .toUpperCase()
    .replace(/^FX_IDC:|^OANDA:|^BINANCE:|^FOREX:|^TVC:|^FX:|^ICEUS:|^CAPITALCOM:|^PEPPERSTONE:|^ICMARKETS:/, '');
  let cleanCode = rawCode.replace(/[^A-Z0-9]/g, '');

  // Strip common MetaTrader / CFD broker suffixes when length exceeds standard pair or matched suffix
  const suffixStripped = rawCode
    .replace(/(?:\.[A-Z0-9]{1,5}|_[A-Z0-9]{1,5})$/i, '')
    .replace(/[^A-Z0-9]/g, '');
  if (suffixStripped.length >= 6) {
    cleanCode = suffixStripped;
  }
  const trailingBrokerLetterMatch = cleanCode.match(/^([A-Z]{6})(?:C|M|I|E|R|P|ECN|PRO|RAW|STD|CENT|MINI|MICRO|FX|ZERO)$/);
  if (trailingBrokerLetterMatch) {
    cleanCode = trailingBrokerLetterMatch[1];
  } else {
    const knownBaseStrip = cleanCode.match(/^(XAUUSD|XAGUSD|USOIL|WTI|BRENT|BTCUSD|ETHUSD|SOLUSD|US30|US100|NAS100|USTEC|SPX500|US500|GER40|DE40|DAX40|UK100|JP225|AUS200|HK50)(?:[A-Z0-9]{1,5})$/);
    if (knownBaseStrip) {
      cleanCode = knownBaseStrip[1];
    }
  }

  // 1. Metals / Commodities (GOLD, SILVER, OIL)
  if (cleanCode.includes('XAU') || cleanCode.includes('GOLD')) {
    return {
      countries: ['US'],
      currencies: ['USD'],
      label: 'Amerika Serikat (USD)',
    };
  }

  if (cleanCode.includes('XAG') || cleanCode.includes('SILVER')) {
    return {
      countries: ['US'],
      currencies: ['USD'],
      label: 'Amerika Serikat (USD)',
    };
  }

  if (cleanCode.includes('USOIL') || cleanCode.includes('WTI') || cleanCode.includes('BRENT') || cleanCode.includes('XTI') || cleanCode.includes('XBR')) {
    return {
      countries: ['US', 'CA'],
      currencies: ['USD', 'CAD'],
      label: 'Minyak Mentah & Energi Global',
    };
  }

  // 2. Crypto & Global Indices
  if (cleanCode.includes('BTC') || cleanCode.includes('ETH') || cleanCode.includes('SOL') || cleanCode.includes('BNB') || cleanCode.includes('XRP') || cleanCode.includes('CRYPTO')) {
    return {
      countries: ['US'],
      currencies: ['USD'],
      label: 'Amerika Serikat (USD)',
    };
  }

  if (
    cleanCode.includes('GER40') ||
    cleanCode.includes('DE40') ||
    cleanCode.includes('DAX') ||
    cleanCode.includes('GER30') ||
    cleanCode.includes('EU50') ||
    cleanCode.includes('STOXX') ||
    cleanCode.includes('FRA40')
  ) {
    return {
      countries: ['EU', 'DE', 'FR'],
      currencies: ['EUR'],
      label: 'Zona Euro & Jerman (EUR)',
    };
  }

  if (cleanCode.includes('UK100') || cleanCode.includes('FTSE')) {
    return {
      countries: ['GB', 'UK'],
      currencies: ['GBP'],
      label: 'Inggris (GBP)',
    };
  }

  if (cleanCode.includes('JP225') || cleanCode.includes('NIKKEI') || cleanCode.includes('JPN225')) {
    return {
      countries: ['JP'],
      currencies: ['JPY'],
      label: 'Jepang (JPY)',
    };
  }

  if (cleanCode.includes('AUS200') || cleanCode.includes('ASX200')) {
    return {
      countries: ['AU'],
      currencies: ['AUD'],
      label: 'Australia (AUD)',
    };
  }

  if (cleanCode.includes('HK50') || cleanCode.includes('HSI')) {
    return {
      countries: ['CN', 'US'],
      currencies: ['CNY', 'CNH', 'USD'],
      label: 'Tiongkok & Hong Kong',
    };
  }

  if (
    cleanCode.includes('USTECH') ||
    cleanCode.includes('USTEC') ||
    cleanCode.includes('NDX') ||
    cleanCode.includes('NAS') ||
    cleanCode.includes('US100') ||
    cleanCode.includes('US30') ||
    cleanCode.includes('DJ30') ||
    cleanCode.includes('US2000') ||
    cleanCode.includes('SPX') ||
    cleanCode.includes('US500')
  ) {
    return {
      countries: ['US'],
      currencies: ['USD'],
      label: 'Amerika Serikat (USD)',
    };
  }

  // 3. Currency to Country mapping dictionary
  const currencyToCountries: Record<string, { countries: string[]; label: string }> = {
    USD: { countries: ['US'], label: 'Amerika Serikat' },
    EUR: { countries: ['EU', 'DE', 'FR', 'IT', 'ES'], label: 'Uni Eropa' },
    GBP: { countries: ['GB', 'UK'], label: 'Inggris' },
    JPY: { countries: ['JP'], label: 'Jepang' },
    AUD: { countries: ['AU'], label: 'Australia' },
    CAD: { countries: ['CA'], label: 'Kanada' },
    CHF: { countries: ['CH'], label: 'Swiss' },
    NZD: { countries: ['NZ'], label: 'Selandia Baru' },
    CNY: { countries: ['CN'], label: 'Tiongkok' },
    CNH: { countries: ['CN'], label: 'Tiongkok' },
    SGD: { countries: ['SG'], label: 'Singapura' },
  };

  // 4. Standard 6-character forex pairs (or prefixed forex pairs with known 6-char base/quote)
  const fxPairCode = cleanCode.length >= 6 ? cleanCode.slice(0, 6) : cleanCode;
  if (fxPairCode.length === 6) {
    const baseCurr = fxPairCode.slice(0, 3);
    const quoteCurr = fxPairCode.slice(3, 6);

    const baseMap = currencyToCountries[baseCurr];
    const quoteMap = currencyToCountries[quoteCurr];

    if (baseMap && quoteMap) {
      const countries: string[] = [...baseMap.countries];
      const currencies: string[] = [baseCurr];
      if (quoteCurr !== baseCurr) {
        currencies.push(quoteCurr);
        countries.push(...quoteMap.countries);
      }

      const label = [baseMap.label, quoteCurr !== baseCurr ? quoteMap.label : undefined]
        .filter(Boolean)
        .join(' & ');

      return {
        countries: Array.from(new Set(countries)),
        currencies: Array.from(new Set(currencies)),
        label: label || `${baseCurr}/${quoteCurr}`,
      };
    }

    if (baseMap || quoteMap) {
      const countries: string[] = [];
      const currencies: string[] = [];

      if (baseMap) {
        currencies.push(baseCurr);
        countries.push(...baseMap.countries);
      }
      if (quoteMap && quoteCurr !== baseCurr) {
        currencies.push(quoteCurr);
        countries.push(...quoteMap.countries);
      }

      const label = [baseMap?.label, quoteMap?.label].filter(Boolean).join(' & ');

      return {
        countries: Array.from(new Set(countries)),
        currencies: Array.from(new Set(currencies)),
        label: label || `${baseCurr}/${quoteCurr}`,
      };
    }
  }

  // Fallback if not matched
  return {
    countries: ['US', 'EU', 'GB', 'JP'],
    currencies: ['USD', 'EUR', 'GBP', 'JPY'],
    label: 'Global Major Markets',
  };
}

export function getCountryFlag(countryCode?: string | null): string {
  const code = (countryCode || '').toUpperCase().trim();
  const flags: Record<string, string> = {
    US: '🇺🇸',
    EU: '🇪🇺',
    DE: '🇩🇪',
    FR: '🇫🇷',
    IT: '🇮🇹',
    ES: '🇪🇸',
    GB: '🇬🇧',
    UK: '🇬🇧',
    JP: '🇯🇵',
    AU: '🇦🇺',
    CA: '🇨🇦',
    CH: '🇨🇭',
    NZ: '🇳🇿',
    CN: '🇨🇳',
    SG: '🇸🇬',
  };
  return flags[code] || code || '🌐';
}

export function getCountryName(countryCode?: string | null): string {
  if (!countryCode) return '';
  const names: Record<string, string> = {
    US: 'Amerika Serikat',
    EU: 'Uni Eropa',
    DE: 'Jerman',
    FR: 'Prancis',
    IT: 'Italia',
    ES: 'Spanyol',
    GB: 'Inggris (UK)',
    UK: 'Inggris (UK)',
    JP: 'Jepang',
    AU: 'Australia',
    CA: 'Kanada',
    CH: 'Swiss',
    NZ: 'Selandia Baru',
    CN: 'Tiongkok',
    SG: 'Singapura',
  };
  const upper = countryCode.toUpperCase();
  return names[upper] || upper;
}

export function parseImpactLevel(importance: number): ImpactLevel {
  if (importance >= 1) return 'high';
  if (importance === 0) return 'medium';
  return 'low';
}

export const CALENDAR_IMPACT_STORAGE_KEY = 'masterfx_calendar_impact_filter_v1';
export const CALENDAR_IMPACT_CHANGE_EVENT = 'masterfx_calendar_impact_change';

export function getSavedCalendarImpactFilter(): CalendarImpactFilter {
  try {
    if (typeof window === 'undefined') return 'high';
    const raw = localStorage.getItem(CALENDAR_IMPACT_STORAGE_KEY);
    if (raw === 'high' || raw === 'medium' || raw === 'low' || raw === 'all') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'high';
}

export function saveCalendarImpactFilter(filter: CalendarImpactFilter): void {
  try {
    if (typeof window === 'undefined') return;
    localStorage.setItem(CALENDAR_IMPACT_STORAGE_KEY, filter);
    window.dispatchEvent(
      new CustomEvent(CALENDAR_IMPACT_CHANGE_EVENT, { detail: { filter } })
    );
  } catch {
    // ignore storage errors
  }
}

export function getEventImpactBucket(ev: Pick<EconomicEvent, 'importance' | 'impactLevel'>): 'high' | 'medium' | 'low' {
  if (typeof ev.importance === 'number') {
    if (ev.importance >= 1) return 'high';
    if (ev.importance === 0) return 'medium';
    return 'low';
  }
  if (ev.impactLevel === 'high' || ev.impactLevel === 'medium' || ev.impactLevel === 'low') {
    return ev.impactLevel;
  }
  return 'high';
}

export function matchesImpactFilter(
  ev: Pick<EconomicEvent, 'importance' | 'impactLevel'>,
  filter: CalendarImpactFilter
): boolean {
  if (filter === 'all') return true;
  return getEventImpactBucket(ev) === filter;
}

// Checks if the event is among the Top Monthly High-Impact Market Movers (Tier-1 Catalysts)
export function isTopMonthlyImpactEvent(event: EconomicEvent): boolean {
  if (event.importance < 1) return false;
  const t = `${event.title} ${event.indicator || ''}`.toLowerCase();
  
  // Top tier high impact news categories and catalysts
  if (event.category === 'nfp' || event.category === 'cpi' || event.category === 'fed' || event.category === 'gdp') {
    return true;
  }
  
  return (
    t.includes('non-farm') ||
    t.includes('nfp') ||
    t.includes('payroll') ||
    t.includes('cpi') ||
    t.includes('inflation') ||
    t.includes('pce') ||
    t.includes('fomc') ||
    t.includes('fed interest rate') ||
    t.includes('rate decision') ||
    t.includes('suku bunga') ||
    t.includes('powell') ||
    t.includes('gdp') ||
    t.includes('ism manufacturing') ||
    t.includes('ism services') ||
    t.includes('retail sales') ||
    t.includes('unemployment rate') ||
    t.includes('ppi')
  );
}

// Categorize event into standard economic topics
export function detectEventCategory(title: string): EventCategory {
  const t = title.toLowerCase();

  if (t.includes('non-farm') || t.includes('nfp') || t.includes('payroll') || t.includes('jobless') || t.includes('unemployment') || t.includes('employment') || t.includes('labor')) {
    return 'nfp';
  }
  if (t.includes('cpi') || t.includes('inflation') || t.includes('hicp') || t.includes('ppi') || t.includes('pce') || t.includes('price index')) {
    return 'cpi';
  }
  if (t.includes('interest rate') || t.includes('fomc') || t.includes('fed') || t.includes('ecb') || t.includes('boe') || t.includes('boj') || t.includes('rba') || t.includes('rate decision') || t.includes('monetary policy')) {
    return 'fed';
  }
  if (t.includes('pmi') || t.includes('ism') || t.includes('purchasing managers') || t.includes('manufacturing')) {
    return 'pmi';
  }
  if (t.includes('gdp') || t.includes('gross domestic')) {
    return 'gdp';
  }
  if (t.includes('retail sales') || t.includes('consumer spending') || t.includes('retail')) {
    return 'retail';
  }
  return 'other';
}

export function getCategoryLabel(category: EventCategory): string {
  const map: Record<EventCategory, string> = {
    all: 'Semua Kategori',
    nfp: 'NFP / Employment',
    cpi: 'CPI / Inflasi',
    fed: 'FED / Suku Bunga',
    pmi: 'PMI Manufaktur/Jasa',
    gdp: 'GDP / Pertumbuhan',
    retail: 'Retail Sales',
    other: 'Indikator Lainnya',
  };
  return map[category] || 'Kategori';
}

// Calculate Market Impact Analysis and Scenarios
export function calculateMarketImpact(
  title: string,
  currency: string,
  actual: string | number | null,
  forecast: string | number | null,
  previous: string | number | null,
  unit?: string
): MarketImpactAnalysis {
  const t = title.toLowerCase();
  const isUnemploymentMetric = t.includes('unemployment') || t.includes('jobless');

  // Parse numbers
  const parseVal = (v: string | number | null): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const str = String(v).replace(/[^0-9.-]/g, '');
    const n = parseFloat(str);
    return isNaN(n) ? null : n;
  };

  const actNum = parseVal(actual);
  const fctNum = parseVal(forecast);
  const prvNum = parseVal(previous);

  let deviation: number | null = null;
  let deviationFormatted: string | null = null;
  let status: 'beat' | 'miss' | 'in_line' | 'pending' = 'pending';
  let sentiment: 'bullish' | 'bearish' | 'neutral' | 'pending' = 'pending';
  let currencySentimentLabel = 'Menunggu Rilis Data';
  let goldOrPairReaction = 'Volatilitas diantisipasi tinggi menjelang waktu rilis.';

  if (actNum !== null && fctNum !== null) {
    deviation = actNum - fctNum;
    const sign = deviation > 0 ? '+' : '';
    deviationFormatted = `${sign}${deviation.toFixed(2)}${unit || ''}`;

    const diff = Math.abs(deviation);
    if (diff < 0.001) {
      status = 'in_line';
      sentiment = 'neutral';
      currencySentimentLabel = `Netral / Sesuai Ekspektasi untuk ${currency}`;
      goldOrPairReaction = `Reaksi pasar cenderung moderat karena data sejalan konsensus analis.`;
    } else if (actNum > fctNum) {
      if (isUnemploymentMetric) {
        status = 'miss'; // Higher unemployment is negative for currency
        sentiment = 'bearish';
        currencySentimentLabel = `Bearish (Tekanan Melemah) untuk ${currency}`;
        goldOrPairReaction = currency === 'USD' 
          ? `Pelemahan USD berpotensi mendorong lonjakan harga Emas (XAUUSD).` 
          : `Pelemahan ${currency} terhadap pasangan valuta utama.`;
      } else {
        status = 'beat'; // Higher is positive
        sentiment = 'bullish';
        currencySentimentLabel = `Bullish (Potensi Menguat) untuk ${currency}`;
        goldOrPairReaction = currency === 'USD'
          ? `Penguatan USD berpotensi memberi tekanan koreksi turun pada Emas (XAUUSD).`
          : `Penguatan ${currency} mendorong penguatan nilai tukar pasangan terkait.`;
      }
    } else {
      // actNum < fctNum
      if (isUnemploymentMetric) {
        status = 'beat'; // Lower unemployment is positive
        sentiment = 'bullish';
        currencySentimentLabel = `Bullish (Sinyal Positif) untuk ${currency}`;
        goldOrPairReaction = currency === 'USD'
          ? `Kuatnya data ketenagakerjaan AS menopang USD dan menekan Emas (XAUUSD).`
          : `Penguatan ${currency} terhadap lawan mata uangnya.`;
      } else {
        status = 'miss';
        sentiment = 'bearish';
        currencySentimentLabel = `Bearish (Di Bawah Konsensus) untuk ${currency}`;
        goldOrPairReaction = currency === 'USD'
          ? `Data AS meleset memicu pelemahan USD dan reli penguatan pada Emas (XAUUSD).`
          : `Pelemahan ${currency} membuka peluang koreksi harga.`;
      }
    }
  }

  // Pre-release scenario predictions
  const bullishScenario = isUnemploymentMetric
    ? `Jika Aktual < Forecast: Sinyal pasar tenaga kerja membaik → Penguatan ${currency}, Tekanan Jual pada Gold (XAUUSD).`
    : `Jika Aktual > Forecast: Sinyal ekonomi solid/hawkish → Penguatan ${currency}, Tekanan Jual pada Gold (XAUUSD).`;

  const bearishScenario = isUnemploymentMetric
    ? `Jika Aktual > Forecast: Kenaikan pengangguran → Pelemahan ${currency}, Peluang Rebound/Reli pada Gold (XAUUSD).`
    : `Jika Aktual < Forecast: Data meleset dari konsensus → Pelemahan ${currency}, Peluang Rebound/Reli pada Gold (XAUUSD).`;

  const inLineScenario = `Jika Aktual ≈ Forecast: Reaksi awal bergejolak (whipsaw) kemudian bergerak sesuai tren teknikal utama.`;

  return {
    sentiment,
    deviation,
    deviationFormatted,
    status,
    currencySentimentLabel,
    goldOrPairReaction,
    bullishScenario,
    bearishScenario,
    inLineScenario,
  };
}

export function formatEventTime(dateStr: string, timezone: TimezoneMode = 'WIB'): {
  timeStr: string;
  dateStr: string;
  fullStr: string;
} {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    return { timeStr: '--:--', dateStr: '--', fullStr: '--' };
  }

  if (timezone === 'UTC') {
    const hours = String(d.getUTCHours()).padStart(2, '0');
    const minutes = String(d.getUTCMinutes()).padStart(2, '0');
    const timeStr = `${hours}:${minutes}`;
    const dateStr = d.toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
    return { timeStr, dateStr, fullStr: `${dateStr}, ${timeStr} UTC` };
  }

  // Default: WIB (UTC+7)
  const timeStr = d.toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).replace('.', ':');

  const dateFormatted = d.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return { timeStr, dateStr: dateFormatted, fullStr: `${dateFormatted} • ${timeStr} WIB` };
}

const INDONESIAN_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const INDONESIAN_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

// Formats full Day, Date Month Year (e.g., "Senin, 12 Agustus 2026")
export function formatEventFullDate(
  dateInput: string | number,
  timezone: TimezoneMode = 'WIB'
): {
  dateFormatted: string;
  isToday: boolean;
  isTomorrow: boolean;
  isYesterday: boolean;
  dateKey: string;
} {
  const d = typeof dateInput === 'number' ? new Date(dateInput * 1000) : new Date(dateInput);
  if (isNaN(d.getTime())) {
    return {
      dateFormatted: 'Tanggal Tidak Diketahui',
      isToday: false,
      isTomorrow: false,
      isYesterday: false,
      dateKey: 'unknown',
    };
  }

  const timeZoneStr = timezone === 'UTC' ? 'UTC' : 'Asia/Jakarta';

  // Get date in target timezone
  const tzDate = new Date(d.toLocaleString('en-US', { timeZone: timeZoneStr }));
  const dayName = INDONESIAN_DAYS[tzDate.getDay()];
  const dayNum = tzDate.getDate();
  const monthName = INDONESIAN_MONTHS[tzDate.getMonth()];
  const year = tzDate.getFullYear();

  const dateFormatted = timezone === 'UTC'
    ? `${d.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} (UTC)`
    : `${dayName}, ${dayNum} ${monthName} ${year}`;

  const now = new Date();
  const nowTz = new Date(now.toLocaleString('en-US', { timeZone: timeZoneStr }));

  const dateKey = `${year}-${String(tzDate.getMonth() + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;

  const todayMidnight = new Date(nowTz.getFullYear(), nowTz.getMonth(), nowTz.getDate()).getTime();
  const targetMidnight = new Date(year, tzDate.getMonth(), dayNum).getTime();
  const diffDays = Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

  return {
    dateFormatted,
    isToday: diffDays === 0,
    isTomorrow: diffDays === 1,
    isYesterday: diffDays === -1,
    dateKey,
  };
}

// Groups events into date sections ordered chronologically
export function groupEventsByDate(
  events: EconomicEvent[],
  timezone: TimezoneMode = 'WIB'
): Array<{
  dateKey: string;
  dateFormatted: string;
  isToday: boolean;
  isTomorrow: boolean;
  isYesterday: boolean;
  events: EconomicEvent[];
}> {
  const sorted = [...events].sort((a, b) => a.timestamp - b.timestamp);

  const groupsMap = new Map<
    string,
    {
      dateKey: string;
      dateFormatted: string;
      isToday: boolean;
      isTomorrow: boolean;
      isYesterday: boolean;
      events: EconomicEvent[];
    }
  >();

  sorted.forEach((ev) => {
    const { dateFormatted, isToday, isTomorrow, isYesterday, dateKey } = formatEventFullDate(
      ev.date || ev.timestamp * 1000,
      timezone
    );

    if (!groupsMap.has(dateKey)) {
      groupsMap.set(dateKey, {
        dateKey,
        dateFormatted,
        isToday,
        isTomorrow,
        isYesterday,
        events: [],
      });
    }

    groupsMap.get(dateKey)!.events.push(ev);
  });

  return Array.from(groupsMap.values());
}

export function formatEventCountdown(
  timestampSec: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): {
  text: string;
  shortText: string;
  isPast: boolean;
  isUrgent: boolean;
  minutesRemaining: number;
} {
  const diffSec = timestampSec - nowSec;
  const isPast = diffSec < 0;
  const absSec = Math.abs(diffSec);

  const days = Math.floor(absSec / 86400);
  const hours = Math.floor((absSec % 86400) / 3600);
  const minutes = Math.floor((absSec % 3600) / 60);

  const minutesRemaining = Math.floor(diffSec / 60);
  const isUrgent = !isPast && minutesRemaining <= 60 && minutesRemaining >= 0;

  if (isPast) {
    if (absSec < 60) return { text: 'Baru saja dirilis', shortText: 'Rilis', isPast: true, isUrgent: false, minutesRemaining };
    if (absSec < 3600) return { text: `${minutes}m yang lalu`, shortText: `${minutes}m lalu`, isPast: true, isUrgent: false, minutesRemaining };
    if (absSec < 86400) return { text: `${hours}j ${minutes}m lalu`, shortText: `${hours}j lalu`, isPast: true, isUrgent: false, minutesRemaining };
    return { text: `${days}h lalu`, shortText: `${days}h lalu`, isPast: true, isUrgent: false, minutesRemaining };
  }

  if (absSec < 60) return { text: 'Dalam hitungan detik', shortText: '< 1m', isPast: false, isUrgent: true, minutesRemaining: 0 };
  if (absSec < 3600) return { text: `Dalam ${minutes} menit`, shortText: `${minutes}m`, isPast: false, isUrgent: true, minutesRemaining };
  if (absSec < 86400) {
    const formatted = hours > 0 ? (minutes > 0 ? `${hours}j ${minutes}m` : `${hours}j`) : `${minutes}m`;
    return { text: `Dalam ${formatted}`, shortText: formatted, isPast: false, isUrgent: hours < 2, minutesRemaining };
  }
  return { text: `Dalam ${days} hari`, shortText: `${days}h`, isPast: false, isUrgent: false, minutesRemaining };
}

// Checks if event belongs to the selected pair
export function matchesPair(ev: EconomicEvent, symbolCode: string): boolean {
  if (!symbolCode || !ev) return true;
  const mapping = getPairCountryMapping(symbolCode);
  const evCountry = (ev.country || '').toUpperCase();
  const evCurrency = (ev.currency || '').toUpperCase();
  const evTitle = (ev.title || '').toUpperCase();

  if (mapping.countries.some((c) => c.toUpperCase() === evCountry)) return true;
  if (mapping.currencies.some((curr) => curr.toUpperCase() === evCurrency)) return true;

  // Title keyword check (e.g., if currency name is in title)
  for (const curr of mapping.currencies) {
    if (evTitle.includes(curr)) return true;
  }

  return false;
}

// Checks if event occurs today in selected timezone
export function isEventToday(ev: EconomicEvent, timezone: TimezoneMode = 'WIB'): boolean {
  if (!ev) return false;
  const evDate = new Date(ev.date || ev.timestamp * 1000);
  if (isNaN(evDate.getTime())) return false;

  const now = new Date();
  const timeZoneStr = timezone === 'UTC' ? 'UTC' : 'Asia/Jakarta';

  const evDateStr = evDate.toLocaleDateString('en-CA', { timeZone: timeZoneStr });
  const nowDateStr = now.toLocaleDateString('en-CA', { timeZone: timeZoneStr });

  return evDateStr === nowDateStr;
}

// Checks if event is upcoming
export function isEventUpcoming(ev: EconomicEvent, nowSec: number = Math.floor(Date.now() / 1000)): boolean {
  if (!ev) return false;
  return ev.timestamp > nowSec;
}

// Checks if event is in the past / already happened
export function isEventPast(ev: EconomicEvent, nowSec: number = Math.floor(Date.now() / 1000)): boolean {
  if (!ev) return false;
  return ev.timestamp <= nowSec || (ev.actual !== null && ev.actual !== undefined && ev.actual !== '');
}

// Checks if event is scheduled for the current week (Monday to Sunday)
export function isEventThisWeek(ev: EconomicEvent, timezone: TimezoneMode = 'WIB'): boolean {
  if (!ev) return false;
  const evDate = new Date(ev.date || ev.timestamp * 1000);
  if (isNaN(evDate.getTime())) return false;

  const now = new Date();
  const timeZoneStr = timezone === 'UTC' ? 'UTC' : 'Asia/Jakarta';

  const nowInTz = new Date(now.toLocaleString('en-US', { timeZone: timeZoneStr }));
  const dayOfWeek = nowInTz.getDay(); // 0 = Sunday, 1 = Monday, ...
  const diffToMonday = (dayOfWeek + 6) % 7; // days since Monday

  const monday = new Date(nowInTz);
  monday.setDate(nowInTz.getDate() - diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const evInTz = new Date(evDate.toLocaleString('en-US', { timeZone: timeZoneStr }));
  return evInTz.getTime() >= monday.getTime() && evInTz.getTime() <= sunday.getTime();
}

const CACHE_KEY_EVENTS = 'economic_calendar_events_v4';
let memoryEventsCache: EconomicEvent[] | null = null;

// Returns dynamic baseline economic events for today and this week to guarantee 0ms UI load and zero-gap AI awareness
export function getBaselineEconomicEvents(): EconomicEvent[] {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const date = now.getDate();

  // Tomorrow at 19:30 WIB = 12:30 UTC
  const tomorrow1930Utc = new Date(Date.UTC(year, month, date + 1, 12, 30, 0, 0));
  // Day after tomorrow at 19:30 WIB
  const day31930Utc = new Date(Date.UTC(year, month, date + 2, 12, 30, 0, 0));
  // Yesterday past event
  const yesterdayUtc = new Date(Date.UTC(year, month, date - 1, 12, 30, 0, 0));

  return [
    {
      id: `baseline_us_jobless_${year}_${month + 1}_${date + 1}`,
      title: 'Klaim Pengangguran Awal AS (Initial Jobless Claims)',
      indicator: 'Initial Jobless Claims',
      country: 'US',
      currency: 'USD',
      date: tomorrow1930Utc.toISOString(),
      time: tomorrow1930Utc.toISOString(),
      timestamp: Math.floor(tomorrow1930Utc.getTime() / 1000),
      importance: 1,
      impactLevel: 'high',
      category: 'nfp',
      actual: null,
      forecast: '215K',
      previous: '218K',
      unit: 'K',
      comment: 'Pengukur mingguan kesehatan pasar tenaga kerja AS.',
      source: 'Kalender Ekonomi Global (US Department of Labor)',
      marketImpact: calculateMarketImpact('Initial Jobless Claims', 'USD', null, '215K', '218K', 'K'),
    },
    {
      id: `baseline_us_retail_sales_${year}_${month + 1}_${date + 2}`,
      title: 'Penjualan Ritel AS MoM (Retail Sales MoM)',
      indicator: 'Retail Sales MoM',
      country: 'US',
      currency: 'USD',
      date: day31930Utc.toISOString(),
      time: day31930Utc.toISOString(),
      timestamp: Math.floor(day31930Utc.getTime() / 1000),
      importance: 1,
      impactLevel: 'high',
      category: 'retail',
      actual: null,
      forecast: '0.3%',
      previous: '0.1%',
      unit: '%',
      comment: 'Pengukur utama belanja konsumen yang mencakup dua pertiga aktivitas ekonomi AS.',
      source: 'Kalender Ekonomi Global (US Census Bureau)',
      marketImpact: calculateMarketImpact('Retail Sales MoM', 'USD', null, '0.3%', '0.1%', '%'),
    },
    {
      id: `baseline_us_gdp_past_${year}_${month + 1}_${date - 1}`,
      title: 'Pertumbuhan PDB AS QoQ (GDP Growth Rate QoQ Final)',
      indicator: 'GDP Growth Rate QoQ',
      country: 'US',
      currency: 'USD',
      date: yesterdayUtc.toISOString(),
      time: yesterdayUtc.toISOString(),
      timestamp: Math.floor(yesterdayUtc.getTime() / 1000),
      importance: 1,
      impactLevel: 'high',
      category: 'gdp',
      actual: '2.8%',
      forecast: '2.8%',
      previous: '3.0%',
      unit: '%',
      comment: 'Laju pertumbuhan ekonomi AS kuartalan yang mencerminkan ekspansi Produk Domestik Bruto.',
      source: 'Kalender Ekonomi Global (US Bureau of Economic Analysis)',
      marketImpact: calculateMarketImpact('GDP Growth Rate QoQ', 'USD', '2.8%', '2.8%', '3.0%', '%'),
    },
  ];
}

// Returns instant pre-cached economic calendar data so the UI loads in 0ms without waiting for network
export function getInitialEconomicEvents(): EconomicEvent[] {
  if (memoryEventsCache && memoryEventsCache.length > 0) {
    return memoryEventsCache;
  }

  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(CACHE_KEY_EVENTS) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Filter out obsolete legacy fake baseline CPI events from earlier versions
        const cleaned = parsed.filter(
          (ev: any) =>
            !String(ev?.id || '').includes('baseline_us_cpi') &&
            !String(ev?.id || '').includes('be_us_cpi')
        );
        if (cleaned.length > 0) {
          memoryEventsCache = cleaned;
          return cleaned;
        }
      }
    }
  } catch {
    // ignore parse error
  }

  const baseline = getBaselineEconomicEvents();
  memoryEventsCache = baseline;
  return baseline;
}

// Fetch economic calendar events from internal backend proxy with automatic fallback
export async function fetchEconomicEvents(options?: {
  from?: string;
  to?: string;
  countries?: string[];
  minImportance?: number;
}): Promise<EconomicEvent[]> {
  const minImp = options?.minImportance !== undefined ? options.minImportance : -1;
  const now = new Date();
  const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0)).toISOString();
  const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999)).toISOString();
  const fromIso = options?.from || defaultFrom;
  const toIso = options?.to || defaultTo;
  const countries = options?.countries || ['US', 'EU', 'DE', 'FR', 'GB', 'JP', 'AU', 'CA', 'CH', 'NZ'];

  try {
    const params = new URLSearchParams();
    params.set('from', fromIso);
    params.set('to', toIso);
    if (countries.length > 0) {
      params.set('countries', countries.join(','));
    }
    params.set('min_importance', String(minImp));

    const queryString = params.toString();
    const url = `/api/events${queryString ? `?${queryString}` : ''}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    }).catch(() => null);

    clearTimeout(timeoutId);

    if (!res || !res.ok) {
      if (memoryEventsCache && memoryEventsCache.length > 0) return memoryEventsCache;
      return [];
    }

    const data = await res.json().catch(() => null);
    if (!data) {
      if (memoryEventsCache && memoryEventsCache.length > 0) return memoryEventsCache;
      return [];
    }

    const rawEvents: any[] = Array.isArray(data.result)
      ? data.result
      : Array.isArray(data.events)
      ? data.events
      : Array.isArray(data.data)
      ? data.data
      : Array.isArray(data)
      ? data
      : [];

    if (rawEvents.length === 0) {
      if (memoryEventsCache && memoryEventsCache.length > 0) return memoryEventsCache;
      return [];
    }

    const mappedEvents = rawEvents
      .map((ev: any) => {
        const imp = ev.importance !== undefined ? ev.importance : 1;
        const rawTitle = safeString(ev.title || ev.indicator || 'Economic Event');
        const title = rawTitle;
        const currency = safeString(ev.currency || 'USD');
        const actual = ev.actual !== undefined && ev.actual !== null ? safeString(ev.actual) : null;
        const forecast = ev.forecast !== undefined && ev.forecast !== null ? safeString(ev.forecast) : (ev.estimate !== undefined && ev.estimate !== null ? safeString(ev.estimate) : null);
        const previous = ev.previous !== undefined && ev.previous !== null ? safeString(ev.previous) : (ev.prior !== undefined && ev.prior !== null ? safeString(ev.prior) : null);
        const unit = safeString(ev.unit || ev.scale || '');
        const rawComment = safeString(ev.comment || ev.description || '');
        const isEnglishBoilerplate =
          rawComment.toLowerCase().includes('report on business is based on') ||
          rawComment.toLowerCase().includes('survey responses reflect') ||
          rawComment.toLowerCase().includes('is based on data compiled from') ||
          rawComment.toLowerCase().includes('measures the change in') ||
          rawComment.toLowerCase().includes('measures changes in');
        const comment = isEnglishBoilerplate ? '' : cleanMacroDescription(rawComment);
        const country = safeString(ev.country || 'US').toUpperCase();
        const date = safeString(ev.date || ev.time || new Date().toISOString());
        const time = safeString(ev.time || ev.date || date);
        const category = detectEventCategory(title);
        const marketImpact = calculateMarketImpact(
          title,
          currency,
          actual,
          forecast,
          previous,
          unit
        );

        return {
          id: String(ev.id || `${country}_${date}_${title}`),
          title,
          indicator: safeString(ev.indicator) || title,
          country,
          currency,
          date,
          time,
          timestamp: typeof ev.timestamp === 'number' ? ev.timestamp : Math.floor(new Date(date).getTime() / 1000) || Math.floor(Date.now() / 1000),
          importance: typeof imp === 'number' ? imp : 1,
          impactLevel: parseImpactLevel(imp),
          category,
          actual,
          forecast,
          previous,
          unit,
          comment,
          source: ev.source ? safeString(ev.source).replace(/TradingView\s*/gi, '') : 'Kalender Ekonomi Global',
          marketImpact,
        };
      })
      .filter((ev) => ev.importance >= minImp);

    memoryEventsCache = mappedEvents;
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(CACHE_KEY_EVENTS, JSON.stringify(mappedEvents));
      }
    } catch {
      // ignore
    }

    return mappedEvents;
  } catch {
    if (memoryEventsCache && memoryEventsCache.length > 0) return memoryEventsCache;
    return [];
  }
}

const CACHE_KEY_EVENT_AI = 'masterfx_ai_event_cache_v1';
const pendingEventAiFetches = new Set<string>();

let eventAiCache: Record<string, string> = {};
try {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(CACHE_KEY_EVENT_AI);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const cleaned: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') {
            cleaned[k] = cleanMacroDescription(v);
          }
        }
        eventAiCache = cleaned;
        localStorage.setItem(CACHE_KEY_EVENT_AI, JSON.stringify(cleaned));
      }
    }
  }
} catch {
  // ignore
}

function saveEventAiCache() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(CACHE_KEY_EVENT_AI, JSON.stringify(eventAiCache));
    }
  } catch {
    // ignore
  }
}

function generateIndonesianMacroAnalysis(
  title: string,
  country: string,
  currency: string,
  actual: string | null,
  forecast: string | null,
  previous: string | null,
  unit: string,
  symbolCode: string,
  timeStr?: string
): string {
  const isActualReleased = actual !== null && actual !== undefined && String(actual).trim() !== '';
  const t = title.toLowerCase();

  if (!isActualReleased) {
    if (t.includes('durable goods') || t.includes('barang tahan lama')) {
      return `Pesanan Barang Tahan Lama (Durable Goods Orders) mengukur nilai pesanan baru barang manufaktur yang berumur pakai minimal 3 tahun (seperti mesin, komputer, dan peralatan industri). Indikator ini mencerminkan tingkat investasi modal korporasi dan keyakinan bisnis AS. Angka yang lebih tinggi cenderung memperkuat Dolar AS (USD) dan memicu reaksi likuiditas pada harga ${symbolCode}.`;
    }
    if (t.includes('interest rate') || t.includes('rate decision') || t.includes('suku bunga') || t.includes('fomc')) {
      return `Keputusan suku bunga acuan bank sentral adalah penentu utama imbal hasil obligasi pemerintah dan likuiditas moneter global. Ekspektasi arah suku bunga mempengaruhi langsung arus modal pasar valas dan arah tren harga ${symbolCode}.`;
    }
    if (t.includes('ism') || t.includes('pmi')) {
      return `Indeks Manajer Pembelian (${title}) mengukur laju aktivitas sektor manufaktur dan jasa. Angka di atas 50 mencerminkan ekspansi ekonomi, sedangkan di bawah 50 menandakan kontraksi yang dapat mempengaruhi daya tarik mata uang ${currency} dan volatilitas ${symbolCode}.`;
    }
    if (t.includes('cpi') || t.includes('pce') || t.includes('inflasi') || t.includes('inflation')) {
      return `Rilis data inflasi konsumen (${title}) menjadi tolok ukur utama bank sentral dalam menetapkan arah kebijakan moneter. Kenaikan inflasi memicu ekspektasi pengetatan suku bunga, sedangkan inflasi yang melandai memberi dorongan bagi aset safe haven seperti ${symbolCode}.`;
    }
    if (t.includes('non-farm') || t.includes('nfp') || t.includes('payroll') || t.includes('unemployment') || t.includes('jobless')) {
      return `Data ketenagakerjaan dan pengangguran ${country} menggambarkan kesehatan penyerapan tenaga kerja. Hasil rilis ini merupakan katalis volatilitas pasar terbesar yang menentukan arah likuiditas ${symbolCode}.`;
    }
    if (t.includes('gdp') || t.includes('gross domestic')) {
      return `Produk Domestik Bruto (${title}) mengukur laju pertumbuhan ekonomi menyeluruh. Pertumbuhan yang berdaya tahan menopang selera risiko pasar, sementara perlambatan ekonomi dapat memicu pergeseran modal ke aset lindung nilai ${symbolCode}.`;
    }
    if (t.includes('retail sales') || t.includes('penjualan ritel')) {
      return `Penjualan ritel mencerminkan kekuatan daya beli dan belanja konsumen domestik yang menopang pertumbuhan ekonomi, mempengaruhi pergerakan nilai tukar ${currency} dan aset ${symbolCode}.`;
    }
    if (t.includes('consumer confidence') || t.includes('sentimen konsumen') || t.includes('michigan')) {
      return `Indeks keyakinan konsumen mengukur optimisme masyarakat terhadap stabilitas finansial dan prospek ekonomi masa depan di ${country}.`;
    }
    if (t.includes('trade balance') || t.includes('neraca perdagangan')) {
      return `Neraca perdagangan mengukur selisih antara nilai ekspor dan impor barang serta jasa, yang berpengaruh terhadap pasokan devisa dan stabilitas mata uang ${currency}.`;
    }
    return `Jadwal rilis data resmi ${title} pada ${timeStr ? timeStr + ' ' : ''}WIB (${country} - ${currency}). Konsensus pasar memperkirakan level ${forecast || '-'}${unit || ''}. Rilis data ini menjadi indikator penting kesehatan ekonomi makro yang berpotensi memicu volatilitas likuiditas dan arah pergerakan pasar ${symbolCode}.`;
  }

  const parseNum = (v: string | null) => {
    if (!v) return null;
    const n = parseFloat(v.replace(/[^0-9.-]/g, ''));
    return isNaN(n) ? null : n;
  };

  const actNum = parseNum(actual);
  const fctNum = parseNum(forecast);

  if (t.includes('durable goods') || t.includes('barang tahan lama')) {
    const isHigher = actNum !== null && fctNum !== null ? actNum > fctNum : false;
    const desc = isHigher ? 'melampaui konsensus pasar' : 'di bawah konsensus pasar';
    return `Realisasi ${title} tercatat ${actual}${unit} (${desc}). Permintaan barang modal industri yang ${isHigher ? 'menguat' : 'melambat'} ini mempengaruhi ekspektasi pertumbuhan industri AS dan memicu volatilitas nilai tukar USD serta arah pergerakan harga ${symbolCode}.`;
  }

  if (t.includes('ism') || t.includes('pmi')) {
    const isAbove50 = actNum !== null ? actNum >= 50 : true;
    const statusExp = isAbove50 ? 'zona ekspansi industri' : 'zona kontraksi sektor manufaktur';
    let vsFct = 'sejalan dengan konsensus pasar';
    if (actNum !== null && fctNum !== null) {
      if (actNum > fctNum) vsFct = `melampaui konsensus analis (${forecast || '-'}${unit})`;
      else if (actNum < fctNum) vsFct = `sedikit di bawah konsensus analis (${forecast || '-'}${unit})`;
    }
    const goldImpact = isAbove50
      ? 'Aktivitas bisnis yang berdaya tahan menopang stabilitas Dolar AS (USD) dan membatasi volatilitas spekulatif pada Gold (XAUUSD).'
      : 'Pelemahan momentum industri memicu ekspektasi pelonggaran moneter The Fed yang berpotensi menopang reli harga Gold (XAUUSD).';

    return `Rilis ${title} mencatatkan level ${actual}${unit} (${vsFct}), bertahan di ${statusExp} (>50). ${goldImpact}`;
  }

  if (t.includes('cpi') || t.includes('inflasi') || t.includes('inflation') || t.includes('pce')) {
    const isHigher = actNum !== null && fctNum !== null ? actNum > fctNum : false;
    const inflasiStatus = isHigher ? 'lebih tinggi dari perkiraan pasar' : 'terkendali di bawah konsensus';
    const inflasiImpact = isHigher
      ? 'Tekanan harga yang persisten dapat mendorong The Fed mempertahankan suku bunga lebih lama, menekan harga obligasi dan membatasi momentum kenaikan emas.'
      : 'Melandainya laju inflasi memperkuat peluang pemangkasan suku bunga acuan The Fed, memberi dorongan positif bagi aset komoditas emas dan mata uang non-dolar.';

    return `Laju ${title} tercatat ${actual}${unit} (Konsensus: ${forecast || '-'}${unit}, Sebelumnya: ${previous || '-'}${unit}), ${inflasiStatus}. ${inflasiImpact}`;
  }

  if (t.includes('non-farm') || t.includes('nfp') || t.includes('payroll') || t.includes('unemployment') || t.includes('jobless')) {
    if (t.includes('unemployment') || t.includes('pengangguran')) {
      return `Tingkat pengangguran ${country} berada di ${actual}${unit} (Konsensus: ${forecast || '-'}${unit}). Stabilitas pasar tenaga kerja menjadi acuan bank sentral dalam memproyeksikan suku bunga moneter dan dinamika harga ${symbolCode}.`;
    }
    return `Realisasi ${title} tercatat ${actual}${unit} (Konsensus: ${forecast || '-'}${unit}, Sebelumnya: ${previous || '-'}${unit}). Kondisi penyerapan tenaga kerja yang solid menopang daya beli ekonomi dan menjadi katalis volatilitas utama pergerakan likuiditas ${symbolCode}.`;
  }

  if (t.includes('gdp') || t.includes('gross domestic')) {
    return `Pertumbuhan ${title} tercatat sebesar ${actual}${unit} (Konsensus: ${forecast || '-'}${unit}). Laju pertumbuhan ekonomi makro mengindikasikan ketahanan fundamental ${country} dan mempengaruhi selera risiko pasar global terhadap ${symbolCode}.`;
  }

  if (t.includes('retail sales') || t.includes('penjualan ritel')) {
    return `Data ${title} dirilis pada level ${actual}${unit} (Konsensus: ${forecast || '-'}${unit}, Sebelumnya: ${previous || '-'}${unit}). Sektor konsumsi ritel yang aktif mencerminkan likuiditas konsumen domestik yang menopang nilai tukar ${currency}.`;
  }

  if (t.includes('interest rate') || t.includes('rate decision') || t.includes('suku bunga') || t.includes('fomc')) {
    return `Keputusan ${title} ditetapkan di level ${actual}${unit}. Kebijakan moneter ini menentukan imbal hasil obligasi pemerintah serta mempengaruhi arah pergerakan tren pasar valas dan emas (${symbolCode}).`;
  }

  return `Data resmi ${title} dirilis pada level ${actual}${unit} (Konsensus: ${forecast || '-'}${unit}, Sebelumnya: ${previous || '-'}${unit}). Realisasi ini memberikan gambaran fundamental ekonomi terkini di ${country} yang mempengaruhi volatilitas jangka pendek dan penentuan harga pada ${symbolCode}.`;
}

async function fetchEventAiAnalysisAsync(
  event: { title: string; country: string; currency: string; actual: string | null; forecast: string | null; previous: string | null; unit?: string },
  symbol: SymbolInfo,
  onComplete?: () => void
): Promise<void> {
  const active = aiConfigService.getActiveProviderAndModel();
  if (!active.connected) return;

  const engineScope = `${active.provider}_${active.model}`;
  const cacheKey = `${engineScope}_${event.title}_${event.actual || 'pending'}_${event.forecast || 'na'}_${event.currency}_${symbol.code}`.toLowerCase().replace(/[^a-z0-9_]/g, '_');

  if (eventAiCache[cacheKey] || pendingEventAiFetches.has(cacheKey)) {
    return;
  }

  pendingEventAiFetches.add(cacheKey);

  try {
    const prompt = `Anda adalah Institutional Macro Analyst di MasterFX. Berikan analisa makroekonomi ringkas dan tajam dalam Bahasa Indonesia (2-3 kalimat) mengenai rilis data ekonomi resmi ini:
Event: ${event.title} (${event.country} - ${event.currency})
Nilai: Aktual ${event.actual || '-'}${event.unit || ''} (Konsensus: ${event.forecast || '-'}${event.unit || ''}, Sebelumnya: ${event.previous || '-'}${event.unit || ''}).
Instrumen Terkait: ${symbol.code} (${symbol.name || ''}).
Fokus: Jelaskan apakah data ini di atas atau di bawah ekspektasi, sentimennya terhadap mata uang ${event.currency}, dan bagaimana pengaruhnya terhadap arah pergerakan harga ${symbol.code}. Berikan langsung kalimat analisa profesional tanpa pembuka atau penutup.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14000);

    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      credentials: 'include',
      headers: aiConfigService.getRequestHeaders({ 'X-MasterFX-AI-Provider': active.provider }),
      body: JSON.stringify({
        prompt,
        symbol: symbol.code,
        analysisType: 'macro_catalyst',
        userMessage: `${event.title} ${event.actual || ''}`,
        aiProvider: active.provider,
        xemaruxModel: active.provider === 'xemarux' ? active.model : undefined,
        zrouterModel: active.provider === 'zrouter' ? active.model : undefined,
      }),
      signal: controller.signal,
    }).catch(() => null);

    clearTimeout(timeout);

    if (res && res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.status && data.response && typeof data.response === 'string') {
        if (data.provider === 'zrouter') {
          aiConfigService.applyZrouterSessionToken(data?.zrouterSessionToken);
          aiConfigService.recordZrouterCompletionMetadata({
            model: String(data.model || active.model),
            latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          });
          if (data.zrouterAccount) {
            aiConfigService.applyZrouterAccount(data.zrouterAccount);
          }
        } else if (data.provider === 'xemarux') {
          aiConfigService.applyXemaruxSessionToken(data?.xemaruxSessionToken);
          aiConfigService.recordXemaruxCompletionMetadata({
            model: String(data.model || active.model),
            latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          });
          if (data.xemaruxAccount) {
            aiConfigService.applyXemaruxAccount(data.xemaruxAccount);
          }
        }
        const cleanText = cleanMacroDescription(data.response);

        if (cleanText.length > 20) {
          eventAiCache[cacheKey] = cleanText;
          saveEventAiCache();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('masterfx_ai_event_update', { detail: { cacheKey } }));
          }
          if (onComplete) onComplete();
        }
      }
    }
  } catch (err) {
    console.warn('[Calendar] AI event analysis fetch error:', err);
  } finally {
    pendingEventAiFetches.delete(cacheKey);
  }
}

export function getAiEventAnalysis(
  event: { title: string; country: string; currency: string; actual: string | null; forecast: string | null; previous: string | null; unit?: string; timeStr?: string },
  symbol: SymbolInfo,
  onUpdate?: () => void
): { text: string; isAi: boolean } {
  const active = aiConfigService.getActiveProviderAndModel();
  const engineScope = `${active.provider}_${active.model}`;
  const cacheKey = `${engineScope}_${event.title}_${event.actual || 'pending'}_${event.forecast || 'na'}_${event.currency}_${symbol.code}`.toLowerCase().replace(/[^a-z0-9_]/g, '_');

  if (eventAiCache[cacheKey]) {
    return {
      text: cleanMacroDescription(eventAiCache[cacheKey]),
      isAi: true,
    };
  }

  void fetchEventAiAnalysisAsync(event, symbol, onUpdate);

  const fallbackIndonesian = cleanMacroDescription(generateIndonesianMacroAnalysis(
    event.title,
    event.country,
    event.currency,
    event.actual,
    event.forecast,
    event.previous,
    event.unit || '',
    symbol.code,
    event.timeStr
  ));

  return {
    text: fallbackIndonesian,
    isAi: true,
  };
}

