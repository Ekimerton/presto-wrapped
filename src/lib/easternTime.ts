export const PRESTO_TIME_ZONE = 'America/Toronto';

export interface EasternDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  dayIndex: number; // 0 (Sun) - 6 (Sat)
  dayKey: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
}

const easternPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PRESTO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const easternTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PRESTO_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
});

const easternTimeWithZoneFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PRESTO_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

const easternFullTimestampFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PRESTO_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

const utcMinutesOfDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  hour: 'numeric',
  minute: '2-digit',
});

const utcDayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const utcMonthShortFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  month: 'short',
});

const utcMonthYearFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  month: 'short',
  year: 'numeric',
});

const utcDayHeaderFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

const utcDayHeaderWithYearFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export function getEasternDateParts(date: Date): EasternDateParts {
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;

  for (const part of easternPartsFormatter.formatToParts(date)) {
    if (part.type === 'year') {
      year = Number(part.value);
    } else if (part.type === 'month') {
      month = Number(part.value);
    } else if (part.type === 'day') {
      day = Number(part.value);
    } else if (part.type === 'hour') {
      // Guard older ICU/JS engines that occasionally emit "24" for midnight
      hour = Number(part.value) % 24;
    } else if (part.type === 'minute') {
      minute = Number(part.value);
    }
  }

  const dayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const yStr = String(year).padStart(4, '0');
  const mStr = String(month).padStart(2, '0');
  const dStr = String(day).padStart(2, '0');

  return {
    year,
    month,
    day,
    hour,
    minute,
    dayIndex,
    dayKey: `${yStr}-${mStr}-${dStr}`,
    monthKey: `${yStr}-${mStr}`,
  };
}

export function formatEasternTime(
  date: Date,
  opts?: { includeZone?: boolean },
): string {
  return opts?.includeZone
    ? easternTimeWithZoneFormatter.format(date)
    : easternTimeFormatter.format(date);
}

export function formatEasternFullTimestamp(date: Date): string {
  return easternFullTimestampFormatter.format(date);
}

export function formatMinutesOfDay(totalMinutes: number): string {
  const mins = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const refDate = new Date(Date.UTC(2000, 0, 1, Math.floor(mins / 60), mins % 60));
  return utcMinutesOfDayFormatter.format(refDate);
}

export function formatCalendarDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return utcDayKeyFormatter.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatCalendarMonthKey(
  monthKey: string,
  singleYear: boolean,
): string {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, 1));
  return singleYear
    ? utcMonthShortFormatter.format(date)
    : utcMonthYearFormatter.format(date);
}

export function formatCalendarDayHeader(
  dayKey: string,
  includeYear: boolean,
): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return includeYear
    ? utcDayHeaderWithYearFormatter.format(date)
    : utcDayHeaderFormatter.format(date);
}

export function shiftCalendarDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yStr = String(shifted.getUTCFullYear()).padStart(4, '0');
  const mStr = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dStr = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yStr}-${mStr}-${dStr}`;
}

export function easternWallClockToDate(
  year: number,
  month1to12: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0,
): Date {
  const targetWallMs = Date.UTC(year, month1to12 - 1, day, hour, minute, 0, 0);

  const p1 = getEasternDateParts(new Date(targetWallMs));
  const wall1Ms = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, 0, 0);
  const candidateMs = targetWallMs + (targetWallMs - wall1Ms);

  const p2 = getEasternDateParts(new Date(candidateMs));
  const wall2Ms = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, 0, 0);
  const minuteAlignedMs = candidateMs + (targetWallMs - wall2Ms);
  return new Date(minuteAlignedMs + second * 1000);
}

export function easternWallClockToIso(
  year: number,
  month1to12: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0,
): string {
  return easternWallClockToDate(
    year,
    month1to12,
    day,
    hour,
    minute,
    second,
  ).toISOString();
}
