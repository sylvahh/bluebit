// Everything Blue Bit stores. The JSON shape matches the Mac app's data.json exactly
// (field names, omitted empty optionals, uppercase UUIDs), so one file works on both.
// Port of BlueBitCore/Models.swift.

import type { Day } from "./day";
import { WEEKDAY_SHORT } from "./day";

export interface TaskItem {
  id: string;
  title: string;
  /** Weight from 1 to 3. */
  stars: number;
  done: boolean;
  /** Set when the task was copied from a routine. Note the capital "ID", as in the Mac file. */
  routineID?: string;
  /** Set when the task was brought back from an earlier day's carry-over tray. */
  carriedFrom?: Day;
}

/** Unfinished tasks offered back on a new morning. Nothing moves until the person brings it. */
export interface Tray {
  from: Day;
  tasks: TaskItem[];
}

export interface DaySheet {
  tasks: TaskItem[];
  tray?: Tray;
  /** Changed after the day ended. */
  edited: boolean;
}

export interface Routine {
  id: string;
  title: string;
  stars: number;
  /** 0 = Monday … 6 = Sunday. Kept sorted with no repeats. */
  weekdays: number[];
}

export interface BlueBitData {
  version: number;
  days: Record<Day, DaySheet>;
  routines: Routine[];
  /** Hour (0–6) at which the day turns over. */
  dayEndHour: number;
  /** The last day a new sheet was prepared for. Rollover runs once per day. */
  lastRolledDay?: Day;
}

export const CURRENT_VERSION = 1;
export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** While set, ids come from here instead of being random (see `withIds`). */
let idSource: (() => string) | null = null;

/** A new id in the Mac app's format (uppercase UUID). */
export function newId(): string {
  return idSource ? idSource() : randomId();
}

function randomId(): string {
  return crypto.randomUUID().toUpperCase();
}

/**
 * Runs `fn` so that the ids it creates are the ones in `ids`, in order. Ids it needs beyond
 * the list are made fresh and appended. Running the same edit again with the same list makes
 * the same ids, so an edit can be replayed on newer data and still mean the same tasks.
 */
export function withIds<T>(ids: string[], fn: () => T): T {
  let i = 0;
  const previous = idSource;
  idSource = () => {
    if (i >= ids.length) ids.push(randomId());
    return ids[i++];
  };
  try {
    return fn();
  } finally {
    idSource = previous;
  }
}

export function clampStars(n: number): number {
  return Math.min(3, Math.max(1, Math.round(n)));
}

export function makeTask(fields: {
  title: string;
  stars?: number;
  done?: boolean;
  routineID?: string;
  carriedFrom?: Day;
}): TaskItem {
  const t: TaskItem = { id: newId(), title: fields.title, stars: clampStars(fields.stars ?? 1), done: fields.done ?? false };
  if (fields.routineID !== undefined) t.routineID = fields.routineID;
  if (fields.carriedFrom !== undefined) t.carriedFrom = fields.carriedFrom;
  return t;
}

export function isRoutineTask(t: TaskItem): boolean {
  return t.routineID !== undefined;
}

export function emptySheet(): DaySheet {
  return { tasks: [], edited: false };
}

export function emptyData(): BlueBitData {
  return { version: CURRENT_VERSION, days: {}, routines: [], dayEndHour: 4 };
}

export function makeRoutine(title: string, stars = 1, weekdays: number[] = ALL_WEEKDAYS): Routine {
  return { id: newId(), title, stars: clampStars(stars), weekdays: normalizeWeekdays(weekdays) };
}

export function normalizeWeekdays(days: readonly number[]): number[] {
  return [...new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
}

export function scheduleSummary(r: Routine): string {
  const s = normalizeWeekdays(r.weekdays).join(",");
  if (s === "0,1,2,3,4,5,6") return "Every day";
  if (s === "0,1,2,3,4") return "Weekdays";
  if (s === "5,6") return "Weekends";
  if (s === "") return "Paused, no days picked";
  return normalizeWeekdays(r.weekdays).map((d) => WEEKDAY_SHORT[d]).join(", ");
}
