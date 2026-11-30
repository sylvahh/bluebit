// Calendar days with no time or time zone attached, written "yyyy-MM-dd" exactly like the Mac app.
// All arithmetic runs on UTC noon so it never shifts with daylight saving or the user's locale.
// Port of BlueBitCore/DayKey.swift.

/** A day as "yyyy-MM-dd". Zero-padded, so plain string comparison orders days correctly. */
export type Day = string;

export interface MonthKey {
  readonly year: number;
  readonly month: number; // 1–12
}

const MS_PER_DAY = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

export function makeDay(year: number, month: number, day: number): Day {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Parses "yyyy-MM-dd". Returns null for anything that isn't a real calendar day. */
export function parseDay(s: string): Day | null {
  const m = DAY_RE.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth({ year, month })) return null;
  return s;
}

export function isDay(s: unknown): s is Day {
  return typeof s === "string" && parseDay(s) !== null;
}

export function parts(d: Day): { year: number; month: number; day: number } {
  return { year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)), day: Number(d.slice(8, 10)) };
}

/** Noon UTC on this day, in milliseconds. Only for arithmetic. */
function anchor(d: Day): number {
  const p = parts(d);
  return Date.UTC(p.year, p.month - 1, p.day, 12);
}

function fromAnchor(ms: number): Day {
  const date = new Date(ms);
  return makeDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addDays(d: Day, n: number): Day {
  return fromAnchor(anchor(d) + n * MS_PER_DAY);
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: Day, b: Day): number {
  return Math.round((anchor(b) - anchor(a)) / MS_PER_DAY);
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(d: Day): number {
  return (new Date(anchor(d)).getUTCDay() + 6) % 7;
}

export function mondayOf(d: Day): Day {
  return addDays(d, -weekday(d));
}

/** The seven days starting at this day's Monday. */
export function weekDays(d: Day): Day[] {
  const monday = mondayOf(d);
  return [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
}

/** ISO 8601 week number: weeks run Monday to Sunday, week 1 holds the year's first Thursday. */
export function isoWeek(d: Day): number {
  const thursday = addDays(d, 3 - weekday(d));
  const { year } = parts(thursday);
  const ordinal = daysBetween(makeDay(year, 1, 1), thursday); // 0-based day of the year
  return Math.floor(ordinal / 7) + 1;
}

// MARK: Months

export function monthOf(d: Day): MonthKey {
  const p = parts(d);
  return { year: p.year, month: p.month };
}

export function sameMonth(a: MonthKey, b: MonthKey): boolean {
  return a.year === b.year && a.month === b.month;
}

export function compareMonths(a: MonthKey, b: MonthKey): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

export function daysInMonth(m: MonthKey): number {
  return new Date(Date.UTC(m.year, m.month, 0, 12)).getUTCDate();
}

export function firstDay(m: MonthKey): Day {
  return makeDay(m.year, m.month, 1);
}

export function lastDay(m: MonthKey): Day {
  return makeDay(m.year, m.month, daysInMonth(m));
}

export function monthDays(m: MonthKey): Day[] {
  const n = daysInMonth(m);
  const out: Day[] = [];
  for (let i = 1; i <= n; i++) out.push(makeDay(m.year, m.month, i));
  return out;
}

export function addMonths(m: MonthKey, n: number): MonthKey {
  const total = m.year * 12 + (m.month - 1) + n;
  const year = Math.floor(total / 12);
  return { year, month: total - year * 12 + 1 };
}

// MARK: Today

/** The calendar day of `now` in the computer's own time zone. */
export function localDay(now: Date): Day {
  return makeDay(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * The day a person is "living", given when their day ends. With a 4am day end,
 * 1:30am on Thursday still belongs to Wednesday's sheet.
 */
export function logicalToday(now: Date, dayEndHour: number): Day {
  const today = localDay(now);
  return now.getHours() < dayEndHour ? addDays(today, -1) : today;
}

/** Between midnight and the day end, when the clock already shows tomorrow. */
export function isLateNight(now: Date, dayEndHour: number): boolean {
  return now.getHours() < dayEndHour;
}

export const WEEKDAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAY_LETTER = ["M", "T", "W", "T", "F", "S", "S"];
export const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
