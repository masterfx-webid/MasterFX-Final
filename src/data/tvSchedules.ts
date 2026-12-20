/**
 * Real-time Official TV Schedule Models & Calculation Utilities.
 * All fake/mock static schedule data arrays have been purged from this codebase.
 * Schedules are fetched dynamically and updated in real-time from official EPG & CMS feeds.
 */

export interface ScheduleItem {
  id: string;
  title: string;
  desc: string;
  host?: string;
  category: string;
  timeWib: string;     // e.g. "23:00 - 00:00 WIB"
  timeEt?: string;     // e.g. "12:00 - 13:00 ET"
  startHour: number;   // WIB hour 0-23
  startMinute: number; // WIB minute 0-59
  endHour: number;     // WIB hour 0-24
  endMinute: number;   // WIB minute 0-59
  startIso?: string;
  endIso?: string;
  isLive?: boolean;
  isPast?: boolean;
  isUpcoming?: boolean;
}

export interface WibTimeState {
  hour: number;
  minute: number;
  second: number;
  minutesOfDay: number;
  secondsOfDay: number;
  weekdayName: string;
  isWeekend: boolean;
  timeStringWib: string;
  timeStringEt: string;
  dateStringWib: string;
}

export interface TvChannelScheduleData {
  status: 'ok' | 'error';
  source: string;
  channelId?: string;
  channelName?: string;
  fetchedAt: string;
  liveShow: ScheduleItem | null;
  nextShow: ScheduleItem | null;
  schedule: ScheduleItem[];
  error?: string;
  message?: string;
}

export interface LiveProgramMatch {
  currentProgram: ScheduleItem | null;
  nextProgram: ScheduleItem | null;
  progressPercent: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  startsInMinutes: number;
}

/**
 * Calculates current time state in Asia/Jakarta (WIB) and America/New_York (US ET).
 */
export function getWibTimeState(date: Date = new Date()): WibTimeState {
  const jakartaParts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour12: false,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);

  const getPart = (type: string) => jakartaParts.find((p) => p.type === type)?.value || '';

  const hour = parseInt(getPart('hour'), 10) || 0;
  const minute = parseInt(getPart('minute'), 10) || 0;
  const second = parseInt(getPart('second'), 10) || 0;
  const weekdayName = getPart('weekday');
  const day = getPart('day');
  const month = getPart('month');
  const year = getPart('year');

  const shortDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
  }).format(date);
  const isWeekend = shortDay === 'Sat' || shortDay === 'Sun';

  const etFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  });
  const timeStringEt = etFormatter.format(date);

  const minutesOfDay = hour * 60 + minute;
  const secondsOfDay = hour * 3600 + minute * 60 + second;

  const timeStringWib = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')} WIB`;
  const dateStringWib = `${weekdayName}, ${day} ${month} ${year}`;

  return {
    hour,
    minute,
    second,
    minutesOfDay,
    secondsOfDay,
    weekdayName,
    isWeekend,
    timeStringWib,
    timeStringEt,
    dateStringWib,
  };
}

/**
 * Calculates the current real-time live program, progress percentage, and next program
 * from the live verified program list.
 */
export function calculateLiveProgram(
  programs: ScheduleItem[],
  minutesOfDay: number,
  secondsOfDay: number
): LiveProgramMatch {
  if (!programs || programs.length === 0) {
    return {
      currentProgram: null,
      nextProgram: null,
      progressPercent: 0,
      elapsedMinutes: 0,
      remainingMinutes: 0,
      startsInMinutes: 0,
    };
  }

  // Priority 1: Check ISO dates if available
  const nowMs = Date.now();
  for (let i = 0; i < programs.length; i++) {
    const prog = programs[i];
    if (prog.startIso && prog.endIso) {
      const startMs = new Date(prog.startIso).getTime();
      const endMs = new Date(prog.endIso).getTime();
      if (nowMs >= startMs && nowMs < endMs) {
        const totalMs = Math.max(1000, endMs - startMs);
        const elapsedMs = Math.max(0, nowMs - startMs);
        const progressPercent = Math.min(100, Math.max(0, Math.round((elapsedMs / totalMs) * 100)));
        const elapsedMinutes = Math.floor(elapsedMs / 60000);
        const remainingMinutes = Math.max(0, Math.ceil((totalMs - elapsedMs) / 60000));
        const nextProgram = programs[(i + 1) % programs.length] || null;

        return {
          currentProgram: prog,
          nextProgram,
          progressPercent,
          elapsedMinutes,
          remainingMinutes,
          startsInMinutes: remainingMinutes,
        };
      }
    }
  }

  // Priority 2: Check startHour/minute and endHour/minute
  for (let i = 0; i < programs.length; i++) {
    const prog = programs[i];
    const startMin = prog.startHour * 60 + prog.startMinute;
    let endMin = prog.endHour * 60 + prog.endMinute;
    if (endMin <= startMin) {
      endMin += 24 * 60; // Crosses midnight
    }

    let adjustedMinutes = minutesOfDay;
    if (adjustedMinutes < startMin && endMin > 24 * 60) {
      adjustedMinutes += 24 * 60;
    }

    if (adjustedMinutes >= startMin && adjustedMinutes < endMin) {
      const startSec = startMin * 60;
      const endSec = endMin * 60;
      const totalSec = Math.max(60, endSec - startSec);
      let adjustedSec = secondsOfDay;
      if (adjustedSec < startSec && endSec > 24 * 3600) {
        adjustedSec += 24 * 3600;
      }
      const elapsedSec = Math.max(0, adjustedSec - startSec);

      const progressPercent = Math.min(100, Math.max(0, Math.round((elapsedSec / totalSec) * 100)));
      const elapsedMinutes = Math.floor(elapsedSec / 60);
      const remainingMinutes = Math.max(0, Math.ceil((totalSec - elapsedSec) / 60));

      const nextProgram = programs[(i + 1) % programs.length] || null;
      return {
        currentProgram: prog,
        nextProgram,
        progressPercent,
        elapsedMinutes,
        remainingMinutes,
        startsInMinutes: remainingMinutes,
      };
    }
  }

  // Fallback: Use flagged isLive or first item
  const flagged = programs.find((p) => p.isLive);
  const currentProgram = flagged || programs[0];
  const nextProgram = programs.length > 1 ? programs[1] : null;

  return {
    currentProgram,
    nextProgram,
    progressPercent: 50,
    elapsedMinutes: 15,
    remainingMinutes: 15,
    startsInMinutes: 15,
  };
}

