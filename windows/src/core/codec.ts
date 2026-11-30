// Reading and writing data.json. Decoding is as strict as the Mac app's Swift Codable:
// required fields must be present with the right types, ids must be UUIDs and days real dates.
// Anything else throws, so a damaged file is set aside instead of being half-read.

import { isDay } from "./day";
import type { BlueBitData, DaySheet, Routine, TaskItem, Tray } from "./model";
import { clampStars, normalizeWeekdays } from "./model";

export class DecodeError extends Error {
  constructor(path: string, problem: string) {
    super(`${path}: ${problem}`);
    this.name = "DecodeError";
  }
}

const UUID_RE = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

type Obj = Record<string, unknown>;

/**
 * Fields this version doesn't know (say, from a newer Mac app), kept as they are so saving
 * doesn't drop them. Rules that copy an item keep them; brand-new items start without.
 */
function extras(o: Obj, known: readonly string[]): Obj {
  const out: Obj = {};
  for (const key of Object.keys(o)) if (!known.includes(key)) out[key] = o[key];
  return out;
}

function obj(v: unknown, path: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new DecodeError(path, "expected an object");
  return v as Obj;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new DecodeError(path, "expected a list");
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== "string") throw new DecodeError(path, "expected text");
  return v;
}

function int(v: unknown, path: string): number {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new DecodeError(path, "expected a whole number");
  return v;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") throw new DecodeError(path, "expected true or false");
  return v;
}

function uuid(v: unknown, path: string): string {
  const s = str(v, path);
  if (!UUID_RE.test(s)) throw new DecodeError(path, "expected an id");
  return s.toUpperCase();
}

function day(v: unknown, path: string): string {
  if (!isDay(v)) throw new DecodeError(path, "expected a day like 2026-11-18");
  return v;
}

/** Optional fields: missing or null both mean "not set", as in Swift. */
function opt<T>(o: Obj, key: string, path: string, read: (v: unknown, p: string) => T): T | undefined {
  const v = o[key];
  return v === undefined || v === null ? undefined : read(v, `${path}.${key}`);
}

function task(v: unknown, path: string): TaskItem {
  const o = obj(v, path);
  const t: TaskItem = {
    ...extras(o, ["id", "title", "stars", "done", "routineID", "carriedFrom"]),
    id: uuid(o.id, `${path}.id`),
    title: str(o.title, `${path}.title`),
    stars: clampStars(int(o.stars, `${path}.stars`)),
    done: bool(o.done, `${path}.done`),
  };
  const routineID = opt(o, "routineID", path, uuid);
  if (routineID !== undefined) t.routineID = routineID;
  const carriedFrom = opt(o, "carriedFrom", path, day);
  if (carriedFrom !== undefined) t.carriedFrom = carriedFrom;
  return t;
}

function tray(v: unknown, path: string): Tray {
  const o = obj(v, path);
  return {
    ...extras(o, ["from", "tasks"]),
    from: day(o.from, `${path}.from`),
    tasks: arr(o.tasks, `${path}.tasks`).map((t, i) => task(t, `${path}.tasks[${i}]`)),
  };
}

function sheet(v: unknown, path: string): DaySheet {
  const o = obj(v, path);
  const s: DaySheet = {
    ...extras(o, ["tasks", "tray", "edited"]),
    tasks: arr(o.tasks, `${path}.tasks`).map((t, i) => task(t, `${path}.tasks[${i}]`)),
    edited: bool(o.edited, `${path}.edited`),
  };
  const tr = opt(o, "tray", path, tray);
  if (tr !== undefined) s.tray = tr;
  return s;
}

function routine(v: unknown, path: string): Routine {
  const o = obj(v, path);
  return {
    ...extras(o, ["id", "title", "stars", "weekdays"]),
    id: uuid(o.id, `${path}.id`),
    title: str(o.title, `${path}.title`),
    stars: clampStars(int(o.stars, `${path}.stars`)),
    weekdays: normalizeWeekdays(arr(o.weekdays, `${path}.weekdays`).map((d, i) => int(d, `${path}.weekdays[${i}]`))),
  };
}

/** Parses and checks a data file. Throws DecodeError (or SyntaxError) when it can't be read. */
export function decodeData(json: string): BlueBitData {
  const o = obj(JSON.parse(json), "data");
  const daysObj = obj(o.days, "data.days");
  const days: Record<string, DaySheet> = {};
  for (const key of Object.keys(daysObj).sort()) {
    days[day(key, `data.days["${key}"]`)] = sheet(daysObj[key], `data.days["${key}"]`);
  }
  const data: BlueBitData = {
    ...extras(o, ["version", "days", "routines", "dayEndHour", "lastRolledDay"]),
    version: int(o.version, "data.version"),
    days,
    routines: arr(o.routines, "data.routines").map((r, i) => routine(r, `data.routines[${i}]`)),
    dayEndHour: Math.min(6, Math.max(0, int(o.dayEndHour, "data.dayEndHour"))),
  };
  const last = opt(o, "lastRolledDay", "data", day);
  if (last !== undefined) data.lastRolledDay = last;
  return data;
}

/** The file text. Empty optionals are left out, exactly like the Mac app writes them. */
export function encodeData(data: BlueBitData): string {
  return JSON.stringify(data);
}

/** A deep copy that is safe to edit. */
export function cloneData(data: BlueBitData): BlueBitData {
  return structuredClone(data);
}
