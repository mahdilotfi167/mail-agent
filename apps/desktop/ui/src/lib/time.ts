/**
 * The chosen time zone and calendar system.
 *
 * A "wall" date is a `Date` whose local fields (`getHours`, `getDate`, …) read
 * as the clock in the chosen zone. Use it for grouping and grid arithmetic, and
 * turn it back with `fromWall` before it leaves the screen. Without a zone
 * (the "auto" setting) both conversions do nothing.
 */
export type CalendarSystem = 'gregorian' | 'jalali';

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let cached = formatters.get(key);
  if (!cached) formatters.set(key, (cached = new Intl.DateTimeFormat(locale, options)));
  return cached;
}

/** The zone to hand to `Intl`; `undefined` means the computer's own. */
export function resolveTimeZone(setting?: string): string | undefined {
  if (!setting || setting === 'auto') return undefined;
  try {
    formatter('en-US', { timeZone: setting });
    return setting;
  } catch {
    return undefined;
  }
}

export function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function toWall(value: Date | number | string, timeZone?: string): Date {
  const date = new Date(value);
  if (!timeZone || Number.isNaN(date.getTime())) return date;
  const parts = formatter('en-US-u-ca-gregory-nu-latn', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  const wall = new Date(date);
  wall.setFullYear(part('year'), part('month') - 1, part('day'));
  wall.setHours(part('hour'), part('minute'), part('second'), date.getMilliseconds());
  return wall;
}

export function fromWall(wall: Date, timeZone?: string): Date {
  if (!timeZone || Number.isNaN(wall.getTime())) return new Date(wall);
  const asUtc = (value: Date) =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate(), value.getHours(), value.getMinutes(), value.getSeconds(), value.getMilliseconds());
  const target = asUtc(wall);
  const offset = (instant: number) => asUtc(toWall(instant, timeZone)) - instant;
  return new Date(target - offset(target - offset(target)));
}

/** `2026-12-25T14:03:00+03:30`: the instant as written in the zone. */
export function zonedIso(value: Date, timeZone?: string): string {
  const wall = toWall(value, timeZone);
  const pad = (part: number) => String(part).padStart(2, '0');
  const local = `${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}T${pad(wall.getHours())}:${pad(wall.getMinutes())}:${pad(wall.getSeconds())}`;
  const offset = Math.round((Date.parse(`${local}Z`) - Math.floor(value.getTime() / 1000) * 1000) / 60_000);
  return `${local}${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

export function calendarSystem(localeTag: string): CalendarSystem {
  return new Intl.DateTimeFormat(localeTag).resolvedOptions().calendar === 'persian' ? 'jalali' : 'gregorian';
}

/** Year, month and day of a wall date in the given calendar. */
export function calendarDate(wall: Date, system: CalendarSystem): { year: number; month: number; day: number } {
  if (system === 'gregorian') return { year: wall.getFullYear(), month: wall.getMonth() + 1, day: wall.getDate() };
  const parts = formatter('en-US-u-ca-persian-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(wall);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day') };
}

export function sameMonth(a: Date, b: Date, system: CalendarSystem): boolean {
  const left = calendarDate(a, system);
  const right = calendarDate(b, system);
  return left.year === right.year && left.month === right.month;
}

function shiftDays(wall: Date, days: number): Date {
  const next = new Date(wall);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfMonth(wall: Date, system: CalendarSystem): Date {
  const start = shiftDays(wall, 1 - calendarDate(wall, system).day);
  start.setHours(0, 0, 0, 0);
  return start;
}

/** The same day (or the last one) of the previous or next month. */
export function addMonth(wall: Date, direction: -1 | 1, system: CalendarSystem): Date {
  const start = startOfMonth(wall, system);
  const next = direction === 1 ? startOfMonth(shiftDays(start, 32), system) : startOfMonth(shiftDays(start, -1), system);
  const length = calendarDate(shiftDays(startOfMonth(shiftDays(next, 32), system), -1), system).day;
  return shiftDays(next, Math.min(calendarDate(wall, system).day, length) - 1);
}

/** What the assistant is told about "now" with each message. */
export function agentClock(setting: string | undefined, localeTag: string, now = new Date()) {
  const zone = resolveTimeZone(setting) ?? deviceTimeZone();
  const format = (tag: string) => new Intl.DateTimeFormat(tag, { timeZone: zone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(now);
  const jalali = calendarSystem(localeTag) === 'jalali';
  return {
    now: zonedIso(now, zone),
    timeZone: zone,
    today: jalali
      ? `${format('en-US-u-ca-persian-nu-latn')} (Jalali), ${format('en-US-u-ca-gregory-nu-latn')} (Gregorian)`
      : format('en-US-u-ca-gregory-nu-latn'),
  };
}
