// Example data for screenshots, used only with --seed-demo (a separate data-demo.json; real data
// is never touched). Port of BlueBit/Support/DemoSeed.swift with its own repeatable randomness.

import type { Day } from "../core/day";
import { addDays, logicalToday, weekday } from "../core/day";
import type { BlueBitData, DaySheet, Routine, TaskItem } from "../core/model";
import { emptyData, makeRoutine, makeTask } from "../core/model";

/** mulberry32: small, fast and repeatable. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoData(now: Date): BlueBitData {
  const rand = seeded(18_112_026);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const today = logicalToday(now, 4);
  const workout = makeRoutine("Workout", 2, [0, 2, 4]);
  const deep = makeRoutine("Deep work, 2 hours", 3, [0, 1, 2, 3, 4]);
  const read = makeRoutine("Read 20 pages", 1);
  const organise = makeRoutine("Organise next day", 1);
  const review = makeRoutine("Weekly review", 2, [6]);
  const routines = [workout, deep, read, organise, review];
  const pool: [string, number][] = [
    ["Reply to client emails", 2], ["Groceries", 1], ["Clean the desk", 1], ["Draft newsletter", 2],
    ["Book dentist", 1], ["Stretch 15 min", 1], ["Update resume", 2], ["Water plants", 1],
    ["Plan the weekend", 1], ["Pay electricity bill", 2], ["Back up laptop", 1], ["Call the bank", 1],
  ];

  const data: BlueBitData = { ...emptyData(), routines, dayEndHour: 4, lastRolledDay: today };
  const fromRoutine = (r: Routine, done = false): TaskItem => makeTask({ title: r.title, stars: r.stars, done, routineID: r.id });
  const task = (title: string, stars: number, done = false): TaskItem => makeTask({ title, stars, done });

  for (let d: Day = addDays(today, -50); d < addDays(today, -2); d = addDays(d, 1)) {
    if (rand() < 0.08) continue;
    const tasks = routines.filter((r) => r.weekdays.includes(weekday(d))).map((r) => fromRoutine(r));
    const used = new Set<string>();
    for (let i = int(1, 3); i > 0; i--) {
      const [title, stars] = pool[int(0, pool.length - 1)];
      if (used.has(title)) continue;
      used.add(title);
      const t = task(title, stars);
      if (rand() < 0.16) t.carriedFrom = addDays(d, -1);
      tasks.push(t);
    }
    const p = Math.min(1, 0.42 + rand() * 0.68);
    for (const t of tasks) t.done = rand() < (t.stars === 3 ? p + 0.12 : p);
    data.days[d] = { tasks, edited: false };
  }

  const yesterday = addDays(today, -1);
  data.days[addDays(today, -2)] = sheet([
    fromRoutine(deep, true), fromRoutine(read, true), fromRoutine(organise),
    task("Invoice for October", 2), task("Book dentist", 1, true),
  ]);
  data.days[yesterday] = sheet([
    fromRoutine(deep, true), fromRoutine(read, true), fromRoutine(organise, true),
    makeTask({ title: "Invoice for October", stars: 2, carriedFrom: addDays(today, -2) }),
    task("Fix bike light", 1), task("Reply to client emails", 2, true),
  ]);
  const todays = [task("Apply for jobs", 3), fromRoutine(deep, true), task("Build onboarding flow", 2)];
  if (workout.weekdays.includes(weekday(today))) todays.push(fromRoutine(workout, true));
  todays.push(fromRoutine(read), task("Groceries", 1, true), fromRoutine(organise));
  data.days[today] = {
    tasks: todays,
    edited: false,
    tray: { from: yesterday, tasks: [task("Invoice for October", 2), task("Fix bike light", 1)] },
  };
  const older = Object.keys(data.days).filter((d) => d < addDays(today, -5)).sort();
  const edited = older[older.length - 1];
  if (edited) data.days[edited].edited = true;
  data.days[addDays(today, 2)] = sheet([task("Dentist at 10:30", 2)]);
  data.days[addDays(today, 6)] = sheet([task("Send birthday gift", 2)]);
  return data;
}

function sheet(tasks: TaskItem[]): DaySheet {
  return { tasks, edited: false };
}
