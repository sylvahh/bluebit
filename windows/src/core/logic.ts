// Blue Bit's rules: scores, grades, week reports, editing and the daily rollover.
// Port of BlueBitCore/Logic.swift. Functions that change data take a draft and edit it in place,
// like Swift's `mutating func`; the store hands them a fresh copy.

import type { Day, MonthKey } from "./day";
import { addDays, compareMonths, lastDay, monthDays, weekday } from "./day";
import type { BlueBitData, DaySheet, Routine, TaskItem } from "./model";
import { clampStars, emptySheet, isRoutineTask, makeRoutine, makeTask } from "./model";

// MARK: Scores and grades

export type Grade = "A" | "B" | "C" | "D" | "F";

/** A 8.5+, B 7+, C 5.5+, D 4+, F below. */
export function gradeFor(average: number): Grade {
  if (average >= 8.5) return "A";
  if (average >= 7) return "B";
  if (average >= 5.5) return "C";
  if (average >= 4) return "D";
  return "F";
}

export const GRADE_SCALE = "A 8.5+ · B 7+ · C 5.5+ · D 4+ · F below 4";

/** Stars done ÷ stars planned × 10, to one decimal. null when nothing is planned. */
export function scoreOf(sheet: DaySheet | undefined): number | null {
  if (!sheet) return null;
  let planned = 0;
  let done = 0;
  for (const t of sheet.tasks) {
    planned += t.stars;
    if (t.done) done += t.stars;
  }
  if (planned <= 0) return null;
  return Math.round((done / planned) * 100) / 10;
}

/** Mean of scores, to one decimal. */
export function averageOf(scores: readonly number[]): number | null {
  if (scores.length === 0) return null;
  const sum = scores.reduce((a, b) => a + b, 0);
  return Math.round((sum / scores.length) * 10) / 10;
}

/** "10" for a perfect score, otherwise one decimal; "–" for none. */
export function formatScore(s: number | null | undefined): string {
  if (s === null || s === undefined) return "–";
  return s === 10 ? "10" : s.toFixed(1);
}

/** Heatmap step: 0 = no tasks, 1–5 = rising score, 5 = a perfect 10. */
export function scoreBin(s: number | null | undefined): number {
  if (s === null || s === undefined) return 0;
  if (s >= 10) return 5;
  if (s >= 7.5) return 4;
  if (s >= 5) return 3;
  if (s >= 2.5) return 2;
  return 1;
}

export function scoreOn(data: BlueBitData, day: Day): number | null {
  return scoreOf(data.days[day]);
}

export interface WeekStats {
  days: Day[];
  /** Average of finished days that had tasks. The day in progress is left out until it ends. */
  average: number | null;
  scoredDays: number;
  routinesDone: number;
  routinesTotal: number;
  starsDone: number;
  starsTotal: number;
  best: { day: Day; score: number } | null;
  mostCarried: { title: string; count: number } | null;
}

export function weekStats(data: BlueBitData, monday: Day, today: Day): WeekStats {
  const week = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
  const finished = week.filter((d) => d < today);
  const scored: { day: Day; score: number }[] = [];
  for (const d of finished) {
    const s = scoreOn(data, d);
    if (s !== null) scored.push({ day: d, score: s });
  }
  let routinesDone = 0, routinesTotal = 0, starsDone = 0, starsTotal = 0;
  const carried = new Map<string, number>(); // keeps first-seen order
  for (const d of finished) {
    for (const t of data.days[d]?.tasks ?? []) {
      starsTotal += t.stars;
      if (t.done) starsDone += t.stars;
      if (isRoutineTask(t)) {
        routinesTotal += 1;
        if (t.done) routinesDone += 1;
      }
      if (t.carriedFrom !== undefined) carried.set(t.title, (carried.get(t.title) ?? 0) + 1);
    }
  }
  let best: WeekStats["best"] = null;
  for (const x of scored) if (best === null || x.score > best.score) best = x;
  let mostCarried: WeekStats["mostCarried"] = null;
  for (const [title, count] of carried) if (mostCarried === null || count > mostCarried.count) mostCarried = { title, count };
  return {
    days: week,
    average: averageOf(scored.map((x) => x.score)),
    scoredDays: scored.length,
    routinesDone, routinesTotal, starsDone, starsTotal,
    best, mostCarried,
  };
}

export interface MonthResult {
  average: number;
  scoredDays: number;
  grade: Grade;
  /** The month has ended, so the grade won't change. */
  isFinal: boolean;
}

/** The month's grade from its finished days. null until a day with tasks has ended. */
export function monthResult(data: BlueBitData, month: MonthKey, today: Day): MonthResult | null {
  const scores: number[] = [];
  for (const d of monthDays(month)) {
    if (d >= today) break;
    const s = scoreOn(data, d);
    if (s !== null) scores.push(s);
  }
  const avg = averageOf(scores);
  if (avg === null) return null;
  return { average: avg, scoredDays: scores.length, grade: gradeFor(avg), isFinal: lastDay(month) < today };
}

export function isMonthAfter(a: MonthKey, b: MonthKey): boolean {
  return compareMonths(a, b) > 0;
}

// MARK: Editing

/** "Pay rent !!" → { title: "Pay rent", stars: 2 }. Up to three trailing "!" set the stars; none means 1. */
export function parseTaskInput(raw: string): { title: string; stars: number } | null {
  const v = raw.trim();
  if (v === "") return null;
  let end = v.length;
  while (end > 0 && v[end - 1] === "!") end -= 1;
  const bangs = v.length - end;
  const title = v.slice(0, end).trim();
  if (bangs < 1 || bangs > 3 || title === "") return { title: v, stars: 1 };
  return { title, stars: bangs };
}

function sheetFor(data: BlueBitData, day: Day): DaySheet {
  let s = data.days[day];
  if (!s) {
    s = emptySheet();
    data.days[day] = s;
  }
  return s;
}

function markEdited(data: BlueBitData, day: Day, today: Day): void {
  if (day < today) sheetFor(data, day).edited = true;
}

function findTask(data: BlueBitData, day: Day, id: string): TaskItem | undefined {
  return data.days[day]?.tasks.find((t) => t.id === id);
}

/** Checks or unchecks a task. Future days can't be checked off. Returns the new done state. */
export function toggleTask(data: BlueBitData, id: string, day: Day, today: Day): boolean {
  if (day > today) return false;
  const t = findTask(data, day, id);
  if (!t) return false;
  t.done = !t.done;
  markEdited(data, day, today);
  return t.done;
}

/** Sets stars, or cycles 1 → 2 → 3 → 1 when `stars` is undefined. */
export function setStars(data: BlueBitData, id: string, day: Day, today: Day, stars?: number): void {
  const t = findTask(data, day, id);
  if (!t) return;
  t.stars = clampStars(stars ?? (t.stars % 3) + 1);
  markEdited(data, day, today);
}

export function removeTask(data: BlueBitData, id: string, day: Day, today: Day): void {
  const sheet = data.days[day];
  if (!sheet) return;
  const i = sheet.tasks.findIndex((t) => t.id === id);
  if (i < 0) return;
  sheet.tasks.splice(i, 1);
  markEdited(data, day, today);
}

/**
 * Rewrites a task's title. Trailing "!!" / "!!!" also set the stars. Blank input changes nothing.
 * Returns true when something changed.
 */
export function renameTask(data: BlueBitData, id: string, day: Day, raw: string, today: Day): boolean {
  const parsed = parseTaskInput(raw);
  const t = findTask(data, day, id);
  if (!parsed || !t) return false;
  const setsStars = parsed.title !== raw.trim();
  const stars = setsStars ? parsed.stars : t.stars;
  if (t.title === parsed.title && t.stars === stars) return false;
  t.title = parsed.title;
  t.stars = stars;
  markEdited(data, day, today);
  return true;
}

export function addTask(data: BlueBitData, raw: string, day: Day, today: Day): TaskItem | null {
  const parsed = parseTaskInput(raw);
  if (!parsed) return null;
  const task = makeTask({ title: parsed.title, stars: parsed.stars });
  sheetFor(data, day).tasks.push(task);
  markEdited(data, day, today);
  return task;
}

/** Brings one tray task (or all when `id` is undefined) onto today's sheet. */
export function bringBack(data: BlueBitData, today: Day, id?: string): void {
  const sheet = data.days[today];
  const tray = sheet?.tray;
  if (!sheet || !tray) return;
  const taking = tray.tasks.filter((t) => id === undefined || t.id === id);
  for (const t of taking) sheet.tasks.push(makeTask({ title: t.title, stars: t.stars, carriedFrom: tray.from }));
  const left = tray.tasks.filter((t) => !taking.includes(t));
  if (left.length === 0) delete sheet.tray;
  else sheet.tray = { from: tray.from, tasks: left };
}

/** Dismisses the tray. The tasks stay on the day they came from. */
export function dismissTray(data: BlueBitData, today: Day): void {
  const sheet = data.days[today];
  if (sheet) delete sheet.tray;
}

// MARK: Routines

export function addRoutine(data: BlueBitData, title = "New routine"): Routine {
  const r = makeRoutine(title);
  data.routines.push(r);
  return r;
}

export function updateRoutine(data: BlueBitData, r: Routine): void {
  const i = data.routines.findIndex((x) => x.id === r.id);
  if (i >= 0) data.routines[i] = { ...r, weekdays: [...r.weekdays] };
}

export function deleteRoutine(data: BlueBitData, id: string): void {
  data.routines = data.routines.filter((r) => r.id !== id);
}

/** Routines that will be added to a future day when it arrives. */
export function upcomingRoutines(data: BlueBitData, day: Day): Routine[] {
  const existing = new Set((data.days[day]?.tasks ?? []).map((t) => t.routineID).filter((x) => x !== undefined));
  const wd = weekday(day);
  return data.routines.filter((r) => r.weekdays.includes(wd) && !existing.has(r.id));
}

// MARK: Rollover

/**
 * Prepares the sheet for a new day. Runs at most once per day: adds that weekday's routines
 * and offers unfinished tasks from the last earlier sheet in a tray. Days the app wasn't
 * running stay empty. Returns true when a new sheet was prepared.
 */
export function rollover(data: BlueBitData, today: Day): boolean {
  if (data.lastRolledDay !== undefined && today <= data.lastRolledDay) return false;

  const existing = data.days[today]?.tasks ?? [];
  const present = new Set(existing.map((t) => t.routineID).filter((x) => x !== undefined));
  const wd = weekday(today);
  const fromRoutines = data.routines
    .filter((r) => r.weekdays.includes(wd) && !present.has(r.id))
    .map((r) => makeTask({ title: r.title, stars: r.stars, routineID: r.id }));

  const sheet: DaySheet = data.days[today] ?? emptySheet();
  sheet.tasks = [...fromRoutines, ...existing];

  let source: Day | null = null;
  for (const d of Object.keys(data.days)) {
    if (d < today && data.days[d].tasks.length > 0 && (source === null || d > source)) source = d;
  }
  if (source !== null) {
    const unfinished = data.days[source].tasks.filter((t) => !t.done && !isRoutineTask(t));
    if (unfinished.length > 0) {
      sheet.tray = { from: source, tasks: unfinished.map((t) => makeTask({ title: t.title, stars: t.stars })) };
    }
  }

  data.days[today] = sheet;
  data.lastRolledDay = today;
  return true;
}
