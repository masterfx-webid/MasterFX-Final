import {
  Candle,
  IctKillzonesOutput,
  KzBoxItem,
  KzLineItem,
  KzLineStyle,
  SmcMtfSettings,
} from '../types';

function parseFixedGmtOffsetSeconds(gmtTz: string): number | null {
  if (!gmtTz) return null;
  const upper = gmtTz.trim().toUpperCase();
  if (upper === 'UTC' || upper === 'GMT') return 0;
  if (upper === 'WIB' || upper === 'ASIA/JAKARTA') return 7 * 3600;
  if (upper === 'WITA' || upper === 'ASIA/MAKASSAR' || upper === 'ASIA/SINGAPORE') return 8 * 3600;
  if (upper === 'WIT' || upper === 'ASIA/JAYAPURA') return 9 * 3600;
  const m = upper.match(/^GMT([+-]\d{1,2})(?::?(\d{2}))?$/i);
  if (!m) return null;
  const hours = parseInt(m[1], 10);
  const mins = m[2] ? parseInt(m[2], 10) : 0;
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
  return hours * 3600 + (hours < 0 ? -mins * 60 : mins * 60);
}

// US Eastern Time DST helper (fallback if Intl shortOffset is unavailable)
function getNewYorkOffsetSecondsFallback(timestampSec: number): number {
  const d = new Date(timestampSec * 1000);
  const year = d.getUTCFullYear();
  // Second Sunday in March at 07:00 UTC (02:00 EST -> 03:00 EDT)
  const mar1Day = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const secondSunMar = 1 + ((7 - mar1Day) % 7) + 7;
  const dstStart = Date.UTC(year, 2, secondSunMar, 7, 0, 0) / 1000;

  // First Sunday in November at 06:00 UTC (02:00 EDT -> 01:00 EST)
  const nov1Day = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSunNov = 1 + ((7 - nov1Day) % 7);
  const dstEnd = Date.UTC(year, 10, firstSunNov, 6, 0, 0) / 1000;

  return timestampSec >= dstStart && timestampSec < dstEnd ? -4 * 3600 : -5 * 3600;
}

const ianaFormatterCache = new Map<string, Intl.DateTimeFormat | null>();
function getIanaFormatter(timeZone: string): Intl.DateTimeFormat | null {
  if (ianaFormatterCache.has(timeZone)) {
    return ianaFormatterCache.get(timeZone) ?? null;
  }
  let fmt: Intl.DateTimeFormat | null = null;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    });
  } catch {
    fmt = null;
  }
  ianaFormatterCache.set(timeZone, fmt);
  return fmt;
}

export function getZoneOffsetSecondsAt(gmtTz: string, timestampSec: number = Math.floor(Date.now() / 1000)): number {
  const tz = (gmtTz || 'America/New_York').trim();
  const fixedOffset = parseFixedGmtOffsetSeconds(tz);
  if (fixedOffset !== null) return fixedOffset;

  const fmt = getIanaFormatter(tz);
  if (fmt) {
    try {
      const parts = fmt.formatToParts(new Date(timestampSec * 1000));
      const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || '';
      if (tzPart === 'GMT' || tzPart === 'UTC') return 0;
      const match = tzPart.match(/GMT([+-]\d+)(?::(\d+))?/i);
      if (match) {
        const hrs = parseInt(match[1], 10);
        const mins = match[2] ? parseInt(match[2], 10) : 0;
        if (Number.isFinite(hrs)) {
          return hrs * 3600 + (hrs < 0 ? -mins * 60 : mins * 60);
        }
      }
    } catch {
      // fallback below
    }
  }

  if (tz === 'America/New_York') {
    return getNewYorkOffsetSecondsFallback(timestampSec);
  }
  if (tz === 'Europe/London') return 0;
  if (tz === 'Asia/Tokyo') return 9 * 3600;
  if (tz === 'Australia/Sydney') return 10 * 3600;
  return -5 * 3600;
}

export function isNewYorkDstActive(timestampSec: number = Math.floor(Date.now() / 1000)): boolean {
  return getZoneOffsetSecondsAt('America/New_York', timestampSec) === -4 * 3600;
}

export function convertSessionRangeBetweenZones(
  sessionStr: string,
  fromTz: string,
  toTz: string,
  referenceTimestampSec: number = Math.floor(Date.now() / 1000)
): string {
  const parsed = parseSessionRange(sessionStr);
  if (!parsed) return sessionStr;
  const fromOffsetMin = Math.round(getZoneOffsetSecondsAt(fromTz, referenceTimestampSec) / 60);
  const toOffsetMin = Math.round(getZoneOffsetSecondsAt(toTz, referenceTimestampSec) / 60);
  const deltaMin = toOffsetMin - fromOffsetMin;

  const norm = (m: number) => ((m % 1440) + 1440) % 1440;
  const fmt = (m: number) => {
    const n = norm(m);
    const hh = Math.floor(n / 60);
    const mm = n % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  };

  return `${fmt(parsed.startMin + deltaMin)}-${fmt(parsed.endMin + deltaMin)}`;
}

export function formatWibEquivalent(
  sessionStr: string,
  sourceTz: string,
  referenceTimestampSec: number = Math.floor(Date.now() / 1000)
): string {
  return convertSessionRangeBetweenZones(sessionStr, sourceTz, 'GMT+7', referenceTimestampSec);
}

interface TimeInfo {
  minuteOfDay: number;
  dayIndex: number;
}

interface TimeInfoLookup {
  getInfo: (timestampSec: number) => TimeInfo;
  localToUtc: (localSec: number, hintUtcSec: number) => number;
}

function createTimeInfoLookup(gmtTz: string): TimeInfoLookup {
  const tz = (gmtTz || 'America/New_York').trim();
  const fixedOffset = parseFixedGmtOffsetSeconds(tz);
  const hourOffsetCache = new Map<number, number>();

  const getOffsetSec = (timestampSec: number): number => {
    if (fixedOffset !== null) return fixedOffset;
    const hourBucket = Math.floor(timestampSec / 3600);
    const cached = hourOffsetCache.get(hourBucket);
    if (cached !== undefined) return cached;

    const offset = getZoneOffsetSecondsAt(tz, timestampSec);
    hourOffsetCache.set(hourBucket, offset);
    return offset;
  };

  return {
    getInfo: (timestampSec: number): TimeInfo => {
      const offsetSec = getOffsetSec(timestampSec);
      const localSec = timestampSec + offsetSec;
      const d = new Date(localSec * 1000);
      return {
        minuteOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(),
        dayIndex: Math.floor(localSec / 86400),
      };
    },
    localToUtc: (localSec: number, hintUtcSec: number): number => {
      const off1 = getOffsetSec(hintUtcSec);
      const utc1 = localSec - off1;
      const off2 = getOffsetSec(utc1);
      return localSec - off2;
    },
  };
}

function resolveStepSeconds(candles: Candle[], granularity?: number): number {
  if (typeof granularity === 'number' && Number.isFinite(granularity) && granularity > 0) {
    return granularity;
  }
  if (candles.length < 2) return 60;
  const diffs: number[] = [];
  const start = Math.max(1, candles.length - 20);
  for (let i = start; i < candles.length; i++) {
    const d = candles[i].time - candles[i - 1].time;
    if (d > 0) diffs.push(d);
  }
  if (diffs.length === 0) return 60;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

function parseHHMMToMinutes(raw: string): number | null {
  const clean = raw.replace(/[\s:]/g, '');
  let s = clean;
  if (s.length === 3) s = '0' + s;
  if (s.length !== 4 || !/^\d{4}$/.test(s)) return null;
  const hh = parseInt(s.slice(0, 2), 10);
  const mm = parseInt(s.slice(2, 4), 10);
  if (hh === 24 && mm === 0) return 1440;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function parseSessionRange(sessionStr: string): { startMin: number; endMin: number } | null {
  const parts = (sessionStr || '').split('-');
  if (parts.length !== 2) return null;
  const startMin = parseHHMMToMinutes(parts[0].trim());
  const endMin = parseHHMMToMinutes(parts[1].trim());
  if (startMin === null || endMin === null) return null;
  return { startMin, endMin };
}

function isInSessionWindow(barMin: number, startMin: number, endMin: number): boolean {
  if (startMin < endMin) {
    return barMin >= startMin && barMin < endMin;
  }
  // Crosses midnight (e.g. 20:00-00:00 or 22:00-02:00)
  return barMin >= startMin || barMin < endMin;
}

function getSessionDayKey(dayIndex: number, barMin: number, startMin: number, endMin: number): number {
  if (startMin < endMin) {
    return dayIndex;
  }
  // For midnight-crossing sessions, bars after 00:00 belong to the session that started the previous evening
  return barMin >= startMin ? dayIndex : dayIndex - 1;
}

interface KzInstance {
  index: number;
  enabled: boolean;
  title: string;
  color: string;
  sessionRange: { startMin: number; endMin: number } | null;

  boxes: KzBoxItem[];
  hiLines: KzLineItem[];
  loLines: KzLineItem[];
  mdLines: KzLineItem[];

  hiValid: boolean[];
  loValid: boolean[];
  mdValid: boolean[];

  prevInSession: boolean;
  activeSessionDay: number | null;
}

export function calculateIctKillzones(
  candles: Candle[],
  settings: SmcMtfSettings,
  granularity?: number
): IctKillzonesOutput {
  const empty: IctKillzonesOutput = {
    boxes: [],
    lines: [],
    activeOnTimeframe: false,
  };

  if (!settings.showSessions || !candles || candles.length === 0) {
    return empty;
  }

  const maxDays = Math.max(1, Math.round(settings.kz_max_days ?? 1));
  const timeLookup = createTimeInfoLookup('America/New_York');

  const showKz = settings.kz_show_boxes !== false;
  const showPivots = settings.kz_show_pivots !== false;
  const showMidpoints = Boolean(settings.kz_show_midpoints);
  const showLabels = settings.kz_show_labels !== false;
  const labelRight = settings.kz_label_right !== false;
  const extCurrent = (settings.kz_ext_which || 'Most Recent') === 'Most Recent';
  const extPast = (settings.kz_ext_pivots || 'Until Mitigated') === 'Past Mitigation';

  const kzpStyle: KzLineStyle = settings.kz_pivot_style || 'Solid';
  const kzpWidth = Math.max(1, settings.kz_pivot_width ?? 1);
  const kzmStyle: KzLineStyle = settings.kz_mid_style || 'Dotted';
  const kzmWidth = Math.max(1, settings.kz_mid_width ?? 1);

  // 4 Sesi Killzone ICT Institusional (Default America/New_York EST/EDT):
  // 1. Asia: 20:00-00:00 NY | 2. London: 02:00-05:00 NY | 3. NY AM: 08:30-11:00 NY | 4. NY PM: 13:30-16:00 NY
  const kzInputs = [
    {
      enabled: settings.kz1_enabled !== false,
      color: settings.kz1_color || '#178e61',
      txt: settings.kz1_txt ?? 'Asia',
      session: settings.kz1_session || '20:00-00:00',
    },
    {
      enabled: settings.kz2_enabled !== false,
      color: settings.kz2_color || '#1848cc',
      txt: settings.kz2_txt ?? 'London',
      session: settings.kz2_session || '02:00-05:00',
    },
    {
      enabled: settings.kz3_enabled !== false,
      color: settings.kz3_color || '#c82d39',
      txt: settings.kz3_txt ?? 'NY AM',
      session: settings.kz3_session || '08:30-11:00',
    },
    {
      enabled: settings.kz4_enabled !== false,
      color: settings.kz4_color || '#7c3aed',
      txt: settings.kz4_txt ?? 'NY PM',
      session: settings.kz4_session || '13:30-16:00',
    },
  ];

  const killzones: KzInstance[] = kzInputs.map((cfg, idx) => ({
    index: idx + 1,
    enabled: cfg.enabled,
    title: cfg.txt,
    color: cfg.color,
    sessionRange: parseSessionRange(cfg.session),
    boxes: [],
    hiLines: [],
    loLines: [],
    mdLines: [],
    hiValid: [],
    loValid: [],
    mdValid: [],
    prevInSession: false,
    activeSessionDay: null,
  }));

  for (let barIdx = 0; barIdx < candles.length; barIdx++) {
    const bar = candles[barIdx];
    const { minuteOfDay: barMin, dayIndex } = timeLookup.getInfo(bar.time);

    for (const kz of killzones) {
      if (!kz.enabled || !kz.sessionRange) continue;
      const t = isInSessionWindow(barMin, kz.sessionRange.startMin, kz.sessionRange.endMin);
      const tPrev = kz.prevInSession;
      const sessionDay = t
        ? getSessionDayKey(dayIndex, barMin, kz.sessionRange.startMin, kz.sessionRange.endMin)
        : null;

      // Session Start (also guards against weekend or data gaps joining two separate days)
      const isNewSession = t && (!tPrev || kz.activeSessionDay !== sessionDay);
      if (isNewSession) {
        kz.activeSessionDay = sessionDay;
        kz.boxes.unshift({
          id: `kzb_${kz.index}_${bar.time}`,
          kzIndex: kz.index,
          title: kz.title,
          color: kz.color,
          startTime: bar.time,
          endTime: bar.time,
          high: bar.high,
          low: bar.low,
          startBarIndex: barIdx,
          endBarIndex: barIdx,
        });

        if (showPivots) {
          const kzhLbl = `${kz.title} High`;
          const kzlLbl = `${kz.title} Low`;
          kz.hiLines.unshift({
            id: `kzh_${kz.index}_${bar.time}`,
            category: 'pivot_hi',
            labelText: showLabels ? kzhLbl : '',
            color: kz.color,
            style: kzpStyle,
            width: kzpWidth,
            price: bar.high,
            startTime: bar.time,
            endTime: bar.time,
            labelAlign: labelRight ? 'right' : 'left',
            labelPosition: labelRight ? 'right' : 'above',
            valid: true,
          });
          kz.loLines.unshift({
            id: `kzl_${kz.index}_${bar.time}`,
            category: 'pivot_lo',
            labelText: showLabels ? kzlLbl : '',
            color: kz.color,
            style: kzpStyle,
            width: kzpWidth,
            price: bar.low,
            startTime: bar.time,
            endTime: bar.time,
            labelAlign: labelRight ? 'right' : 'left',
            labelPosition: labelRight ? 'right' : 'below',
            valid: true,
          });
          if (showMidpoints) {
            const avg = (bar.high + bar.low) / 2;
            kz.mdLines.unshift({
              id: `kzm_${kz.index}_${bar.time}`,
              category: 'pivot_md',
              labelText: '',
              color: kz.color,
              style: kzmStyle,
              width: kzmWidth,
              price: avg,
              startTime: bar.time,
              endTime: bar.time,
              valid: true,
            });
            kz.mdValid.unshift(true);
          }
          kz.hiValid.unshift(true);
          kz.loValid.unshift(true);
        }

        if (kz.boxes.length > maxDays) {
          kz.boxes.pop();
        }
        if (kz.hiLines.length > maxDays) {
          kz.hiLines.pop();
          kz.loLines.pop();
          kz.hiValid.pop();
          kz.loValid.pop();
          if (showMidpoints) {
            kz.mdLines.pop();
            kz.mdValid.pop();
          }
        }
      } else if (!t) {
        kz.activeSessionDay = null;
      }

      // Adjust inside session
      if (t && kz.boxes.length > 0) {
        const box = kz.boxes[0];
        box.endTime = bar.time;
        box.endBarIndex = barIdx;
        box.high = Math.max(box.high, bar.high);
        box.low = Math.min(box.low, bar.low);

        if (showPivots && kz.hiLines.length > 0) {
          const hiLine = kz.hiLines[0];
          const loLine = kz.loLines[0];
          hiLine.endTime = bar.time;
          if (bar.high > hiLine.price) {
            hiLine.startTime = bar.time;
            hiLine.price = bar.high;
          }
          loLine.endTime = bar.time;
          if (bar.low < loLine.price) {
            loLine.startTime = bar.time;
            loLine.price = bar.low;
          }
          if (showMidpoints && kz.mdLines.length > 0) {
            const mdLine = kz.mdLines[0];
            const avg = (hiLine.price + loLine.price) / 2;
            mdLine.endTime = bar.time;
            mdLine.price = avg;
          }
        }
      }

      // Pivot & midpoint extension / mitigation
      if (kz.boxes.length > 0 && showPivots) {
        const count = kz.boxes.length;
        for (let i = 0; i < count; i++) {
          if (!extCurrent || i === 0) {
            const hiLine = kz.hiLines[i];
            const loLine = kz.loLines[i];
            if (!hiLine || !loLine) continue;

            if (extPast || kz.hiValid[i]) {
              hiLine.endTime = bar.time;
            }
            if (bar.high > hiLine.price && kz.hiValid[i]) {
              kz.hiValid[i] = false;
              hiLine.valid = false;
            }

            if (extPast || kz.loValid[i]) {
              loLine.endTime = bar.time;
            }
            if (bar.low < loLine.price && kz.loValid[i]) {
              kz.loValid[i] = false;
              loLine.valid = false;
            }

            if (showMidpoints && !t && kz.mdLines[i]) {
              if (extPast || kz.mdValid[i]) {
                kz.mdLines[i].endTime = bar.time;
              }
              if (
                kz.mdValid[i] &&
                bar.low <= kz.mdLines[i].price &&
                bar.high >= kz.mdLines[i].price
              ) {
                kz.mdValid[i] = false;
                kz.mdLines[i].valid = false;
              }
            }
          }
        }
      }

      kz.prevInSession = t;
    }
  }

  // Project active in-progress session(s) forward to their upcoming scheduled closing time
  const lastBar = candles[candles.length - 1];
  const stepSec = resolveStepSeconds(candles, granularity);

  for (const kz of killzones) {
    if (
      !kz.enabled ||
      !kz.sessionRange ||
      !kz.prevInSession ||
      kz.activeSessionDay === null ||
      kz.boxes.length === 0
    ) {
      continue;
    }

    const { startMin, endMin } = kz.sessionRange;
    const endDayIndex = startMin < endMin ? kz.activeSessionDay : kz.activeSessionDay + 1;
    const localEndSec = endDayIndex * 86400 + endMin * 60;
    const sessionEndEpoch = timeLookup.localToUtc(localEndSec, lastBar.time);

    if (sessionEndEpoch > lastBar.time) {
      const stepsToEnd = Math.floor((sessionEndEpoch - 1 - lastBar.time) / stepSec);
      const projectedEndTime = stepsToEnd > 0 ? lastBar.time + stepsToEnd * stepSec : lastBar.time;

      if (projectedEndTime > lastBar.time) {
        const activeBox = kz.boxes[0];
        if (projectedEndTime > activeBox.endTime) {
          activeBox.endTime = projectedEndTime;
        }

        if (showPivots) {
          const activeHi = kz.hiLines[0];
          const activeLo = kz.loLines[0];
          if (activeHi && projectedEndTime > activeHi.endTime) {
            activeHi.endTime = projectedEndTime;
          }
          if (activeLo && projectedEndTime > activeLo.endTime) {
            activeLo.endTime = projectedEndTime;
          }
          if (showMidpoints) {
            const activeMd = kz.mdLines[0];
            if (activeMd && projectedEndTime > activeMd.endTime) {
              activeMd.endTime = projectedEndTime;
            }
          }
        }
      }
    }
  }

  const boxes: KzBoxItem[] = [];
  const lines: KzLineItem[] = [];

  for (const kz of killzones) {
    if (!kz.enabled) continue;
    if (showKz) {
      for (const b of kz.boxes) boxes.push(b);
    }
    if (showPivots) {
      for (const l of kz.hiLines) lines.push(l);
      for (const l of kz.loLines) lines.push(l);
      if (showMidpoints) {
        for (const l of kz.mdLines) lines.push(l);
      }
    }
  }

  return {
    boxes,
    lines,
    activeOnTimeframe: true,
  };
}
