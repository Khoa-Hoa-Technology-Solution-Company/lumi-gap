/** Time-zone aware slot math for scheduled community posts. Pure functions, no I/O. */

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; weekday: number }

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(instant: Date, timeZone: string): LocalParts {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short",
    });
    formatters.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(instant).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), weekday: WEEKDAYS[parts.weekday ?? "Sun"] ?? 0,
  };
}

/** Offset (ms) of `timeZone` from UTC at `instant`. */
function offsetAt(instant: Date, timeZone: string): number {
  const local = localParts(instant, timeZone);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  return asUtc - Math.floor(instant.getTime() / 60_000) * 60_000;
}

/** UTC instant of a local wall-clock time; corrects once more around DST changes. */
function zonedInstant(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let instant = wall - offsetAt(new Date(wall), timeZone);
  instant = wall - offsetAt(new Date(instant), timeZone);
  return new Date(instant);
}

/**
 * The first slot strictly after `from`: one of `times` ("HH:mm", local to `timeZone`) on an allowed weekday
 * (0 = Sunday; empty = every day). Returns null when there is no valid time.
 */
export function nextRunAfter(schedule: { times: string[]; daysOfWeek: number[]; timezone: string }, from: Date): Date | null {
  const times = [...new Set(schedule.times.filter(isValidTime))].sort();
  if (!times.length || !isValidTimeZone(schedule.timezone)) return null;
  const days = new Set(schedule.daysOfWeek.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6));
  const today = localParts(from, schedule.timezone);
  for (let offset = 0; offset <= 7; offset++) {
    // Walk calendar days in the schedule's zone; Date.UTC normalizes month and year rollover.
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
    const weekday = date.getUTCDay();
    if (days.size && !days.has(weekday)) continue;
    for (const time of times) {
      const [hour, minute] = time.split(":").map(Number) as [number, number];
      const candidate = zonedInstant(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hour, minute, schedule.timezone);
      if (candidate.getTime() > from.getTime()) return candidate;
    }
  }
  return null;
}
