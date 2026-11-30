// The Mac app's 27 rule tests (BlueBitCore/Tests), ported one to one, plus checks that the
// Windows app reads and writes the Mac app's data.json without changing it.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  addDays, addMonths, daysBetween, daysInMonth, isoWeek, logicalToday, mondayOf, parseDay, weekday,
} from "./day";
import { decodeData, encodeData } from "./codec";
import {
  addTask, bringBack, dismissTray, formatScore, gradeFor, monthResult, parseTaskInput, renameTask,
  rollover, scoreBin, scoreOf, setStars, toggleTask, upcomingRoutines, weekStats,
} from "./logic";
import type { BlueBitData, DaySheet, TaskItem } from "./model";
import { emptyData, makeRoutine, makeTask, scheduleSummary } from "./model";

function sheet(tasks: [number, boolean][]): DaySheet {
  return { tasks: tasks.map(([stars, done]) => makeTask({ title: "t", stars, done })), edited: false };
}

function data(fields: Partial<BlueBitData> = {}): BlueBitData {
  return { ...emptyData(), ...fields };
}

const roundTrip = (d: BlueBitData) => decodeData(encodeData(d));

describe("Dates", () => {
  test("parses and formats", () => {
    expect(parseDay("2026-11-18")).toBe("2026-11-18");
    expect(parseDay("2026-13-01")).toBeNull();
    expect(parseDay("nonsense")).toBeNull();
    expect(parseDay("2026-02-30")).toBeNull();
  });

  test("arithmetic crosses months and years", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-11-16", "2026-11-19")).toBe(3);
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  test("weekdays start on Monday", () => {
    expect(weekday("2026-11-16")).toBe(0);
    expect(weekday("2026-11-18")).toBe(2);
    expect(weekday("2026-11-22")).toBe(6);
    expect(mondayOf("2026-11-22")).toBe("2026-11-16");
  });

  test.each([
    ["2026-11-18", 47], ["2026-01-01", 1], ["2026-12-31", 53],
    ["2027-01-03", 53], ["2027-01-04", 1], ["2024-12-30", 1],
  ])("ISO week of %s is %i", (day, week) => {
    expect(isoWeek(day)).toBe(week);
  });

  test("months", () => {
    expect(daysInMonth({ year: 2026, month: 2 })).toBe(28);
    expect(daysInMonth({ year: 2024, month: 2 })).toBe(29);
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(addMonths({ year: 2026, month: 1 }, -13)).toEqual({ year: 2024, month: 12 });
  });

  test("day ends at the configured hour", () => {
    // Local times, so this holds in any time zone the tests run in.
    const at = (h: number, m: number) => new Date(2026, 10, 19, h, m);
    expect(logicalToday(at(1, 30), 4)).toBe("2026-11-18");
    expect(logicalToday(at(3, 59), 4)).toBe("2026-11-18");
    expect(logicalToday(at(4, 0), 4)).toBe("2026-11-19");
    expect(logicalToday(at(0, 10), 0)).toBe("2026-11-19");
  });

  test("days of the year don't shift across daylight saving changes", () => {
    // Europe's 2026 switches are 29 March and 25 October. vitest.config.ts runs the tests in Paris time.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Europe/Paris");
    expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
    expect(logicalToday(new Date(2026, 2, 29, 3, 30), 4)).toBe("2026-03-28");
    expect(logicalToday(new Date(2026, 9, 25, 2, 30), 4)).toBe("2026-10-24");
  });

  test("a dictionary of days encodes as an object", () => {
    const d = data({ days: { "2026-11-18": sheet([[2, true]]) } });
    const json = encodeData(d);
    expect(json).toContain('"2026-11-18"');
    expect(decodeData(json).days["2026-11-18"].tasks[0].stars).toBe(2);
  });
});

describe("Scoring", () => {
  test("day score is star-weighted", () => {
    expect(scoreOf(sheet([[2, true], [1, false], [1, false], [3, true], [3, false], [1, true]]))).toBe(5.5);
    expect(scoreOf(sheet([[1, true], [1, true]]))).toBe(10);
    expect(scoreOf(sheet([[1, false]]))).toBe(0);
    expect(scoreOf({ tasks: [], edited: false })).toBeNull();
    expect(scoreOf(undefined)).toBeNull();
  });

  test("rounds to one decimal like the prototype", () => {
    expect(scoreOf(sheet([[1, true], [2, false]]))).toBe(3.3);
    expect(scoreOf(sheet([[2, true], [1, false]]))).toBe(6.7);
  });

  test("formatting", () => {
    expect(formatScore(10)).toBe("10");
    expect(formatScore(7)).toBe("7.0");
    expect(formatScore(null)).toBe("–");
  });

  test("bins", () => {
    expect(scoreBin(null)).toBe(0);
    expect(scoreBin(0)).toBe(1);
    expect(scoreBin(2.5)).toBe(2);
    expect(scoreBin(5)).toBe(3);
    expect(scoreBin(7.5)).toBe(4);
    expect(scoreBin(9.9)).toBe(4);
    expect(scoreBin(10)).toBe(5);
  });

  test("grades", () => {
    expect(gradeFor(8.5)).toBe("A");
    expect(gradeFor(8.4)).toBe("B");
    expect(gradeFor(7)).toBe("B");
    expect(gradeFor(5.5)).toBe("C");
    expect(gradeFor(4)).toBe("D");
    expect(gradeFor(3.9)).toBe("F");
  });

  test("week leaves out today and empty days", () => {
    const today = "2026-11-18";
    const d = data({
      days: {
        "2026-11-16": sheet([[1, true]]),
        "2026-11-17": sheet([[1, true], [1, false]]),
        [today]: sheet([[1, false]]),
      },
    });
    const w = weekStats(d, "2026-11-16", today);
    expect(w.average).toBe(7.5);
    expect(w.scoredDays).toBe(2);
    expect(w.best?.day).toBe("2026-11-16");
    expect(w.starsDone).toBe(2);
    expect(w.starsTotal).toBe(3);
  });

  test("month grade needs a finished day", () => {
    const d = data({ days: { "2026-12-01": sheet([[1, false]]) } });
    const dec = { year: 2026, month: 12 };
    expect(monthResult(d, dec, "2026-12-01")).toBeNull();
    const r = monthResult(d, dec, "2026-12-02");
    expect(r?.grade).toBe("F");
    expect(r?.isFinal).toBe(false);
    expect(monthResult(d, dec, "2027-01-01")?.isFinal).toBe(true);
  });

  test("ties go to the earliest best day and the first carried task", () => {
    const carried = (title: string): TaskItem => makeTask({ title, carriedFrom: "2026-11-15" });
    const d = data({
      days: {
        "2026-11-16": { tasks: [carried("A"), carried("B")], edited: false },
        "2026-11-17": { tasks: [carried("B"), carried("A")], edited: false },
      },
    });
    const w = weekStats(d, "2026-11-16", "2026-11-20");
    expect(w.best?.day).toBe("2026-11-16");
    expect(w.mostCarried).toEqual({ title: "A", count: 2 });
  });
});

describe("Editing", () => {
  test("parses stars from exclamation marks", () => {
    expect(parseTaskInput("Pay rent !!")).toEqual({ title: "Pay rent", stars: 2 });
    expect(parseTaskInput("Ship it!!!")).toEqual({ title: "Ship it", stars: 3 });
    expect(parseTaskInput("Groceries")).toEqual({ title: "Groceries", stars: 1 });
    expect(parseTaskInput("Wow !!!!")).toEqual({ title: "Wow !!!!", stars: 1 });
    expect(parseTaskInput("!!")).toEqual({ title: "!!", stars: 1 });
    expect(parseTaskInput("   ")).toBeNull();
  });

  test("future days can't be checked and past days get marked edited", () => {
    const today = "2026-11-18";
    const d = data();
    const future = addTask(d, "Dentist", "2026-11-20", today)!;
    expect(toggleTask(d, future.id, "2026-11-20", today)).toBe(false);
    expect(d.days["2026-11-20"].edited).toBe(false);

    const past = addTask(d, "Forgot this", "2026-11-17", today)!;
    expect(d.days["2026-11-17"].edited).toBe(true);
    d.days["2026-11-17"].edited = false;
    expect(toggleTask(d, past.id, "2026-11-17", today)).toBe(true);
    expect(d.days["2026-11-17"].edited).toBe(true);

    const now = addTask(d, "Today thing", today, today)!;
    toggleTask(d, now.id, today, today);
    expect(d.days[today].edited).toBe(false);
  });

  test("renaming rewrites the title", () => {
    const today = "2026-11-18";
    const d = data();
    const t = addTask(d, "Aply for jobs !!!", today, today)!;
    expect(renameTask(d, t.id, today, "  Apply for jobs ", today)).toBe(true);
    expect(d.days[today].tasks[0].title).toBe("Apply for jobs");
    expect(d.days[today].tasks[0].stars).toBe(3);
    expect(renameTask(d, t.id, today, "Apply for jobs !", today)).toBe(true);
    expect(d.days[today].tasks[0].stars).toBe(1);
    expect(renameTask(d, t.id, today, "   ", today)).toBe(false);
    expect(d.days[today].tasks[0].title).toBe("Apply for jobs");
    expect(d.days[today].edited).toBe(false);
  });

  test("renaming a past task marks the day edited only when it changes", () => {
    const today = "2026-11-18", past = "2026-11-17";
    const d = data({ days: { [past]: { tasks: [makeTask({ title: "Gym" })], edited: false } } });
    const id = d.days[past].tasks[0].id;
    expect(renameTask(d, id, past, "Gym", today)).toBe(false);
    expect(d.days[past].edited).toBe(false);
    expect(renameTask(d, id, past, "Gym, legs", today)).toBe(true);
    expect(d.days[past].edited).toBe(true);
  });

  test("stars cycle", () => {
    const today = "2026-11-18";
    const d = data();
    const t = addTask(d, "A", today, today)!;
    setStars(d, t.id, today, today);
    expect(d.days[today].tasks[0].stars).toBe(2);
    setStars(d, t.id, today, today, 3);
    setStars(d, t.id, today, today);
    expect(d.days[today].tasks[0].stars).toBe(1);
  });
});

describe("Rollover", () => {
  const weekdays = makeRoutine("Deep work", 3, [0, 1, 2, 3, 4]);
  const everyDay = makeRoutine("Read", 1);

  test("a new day gets routines and a tray", () => {
    const d = data({ routines: [weekdays, everyDay], lastRolledDay: "2026-11-17" });
    d.days["2026-11-17"] = {
      tasks: [
        makeTask({ title: "Invoice", stars: 2 }),
        makeTask({ title: "Done thing", done: true }),
        makeTask({ title: "Read", routineID: everyDay.id }),
      ],
      edited: false,
    };
    expect(rollover(d, "2026-11-18")).toBe(true);
    const s = d.days["2026-11-18"];
    expect(s.tasks.map((t) => t.title)).toEqual(["Deep work", "Read"]);
    expect(s.tray?.from).toBe("2026-11-17");
    expect(s.tray?.tasks.map((t) => t.title)).toEqual(["Invoice"]);
    expect(d.lastRolledDay).toBe("2026-11-18");
  });

  test("running twice on the same day changes nothing", () => {
    const d = data({ routines: [everyDay], lastRolledDay: "2026-11-17" });
    d.days["2026-11-17"] = { tasks: [makeTask({ title: "Left over" })], edited: false };
    rollover(d, "2026-11-18");
    dismissTray(d, "2026-11-18");
    expect(rollover(d, "2026-11-18")).toBe(false);
    expect(d.days["2026-11-18"].tasks.length).toBe(1);
    expect(d.days["2026-11-18"].tray).toBeUndefined();
  });

  test("a dismissed tray survives a reload", () => {
    const d = data({ routines: [everyDay], lastRolledDay: "2026-11-17" });
    d.days["2026-11-17"] = { tasks: [makeTask({ title: "Left over" })], edited: false };
    rollover(d, "2026-11-18");
    dismissTray(d, "2026-11-18");
    const reloaded = roundTrip(d);
    rollover(reloaded, "2026-11-18");
    expect(reloaded.days["2026-11-18"].tray).toBeUndefined();
  });

  test("after a gap the tray comes from the last active sheet", () => {
    const d = data({ routines: [everyDay], lastRolledDay: "2026-11-15" });
    d.days["2026-11-15"] = { tasks: [makeTask({ title: "Old task" })], edited: false };
    rollover(d, "2026-11-18");
    expect(d.days["2026-11-16"]).toBeUndefined();
    expect(d.days["2026-11-17"]).toBeUndefined();
    expect(d.days["2026-11-18"].tray?.from).toBe("2026-11-15");
  });

  test("a planned day keeps its tasks after the routines", () => {
    const d = data({ routines: [weekdays], lastRolledDay: "2026-11-19" });
    d.days["2026-11-20"] = { tasks: [makeTask({ title: "Dentist", stars: 2 })], edited: false };
    rollover(d, "2026-11-20");
    expect(d.days["2026-11-20"].tasks.map((t) => t.title)).toEqual(["Deep work", "Dentist"]);
  });

  test("routines only on their weekdays", () => {
    const d = data({ routines: [weekdays], lastRolledDay: "2026-11-20" });
    rollover(d, "2026-11-21"); // Saturday
    expect(d.days["2026-11-21"].tasks).toEqual([]);
  });

  test("bringing back marks where it came from", () => {
    const d = data({ lastRolledDay: "2026-11-17" });
    d.days["2026-11-17"] = { tasks: [makeTask({ title: "A" }), makeTask({ title: "B", stars: 2 })], edited: false };
    rollover(d, "2026-11-18");
    const first = d.days["2026-11-18"].tray!.tasks[0].id;
    bringBack(d, "2026-11-18", first);
    expect(d.days["2026-11-18"].tasks.map((t) => t.title)).toEqual(["A"]);
    expect(d.days["2026-11-18"].tasks[0].carriedFrom).toBe("2026-11-17");
    expect(d.days["2026-11-18"].tray?.tasks.length).toBe(1);
    bringBack(d, "2026-11-18");
    expect(d.days["2026-11-18"].tray).toBeUndefined();
    expect(d.days["2026-11-18"].tasks.at(-1)?.stars).toBe(2);
  });

  test("the first ever launch just prepares today", () => {
    const d = data();
    expect(rollover(d, "2026-11-18")).toBe(true);
    expect(d.days["2026-11-18"]).toEqual({ tasks: [], edited: false });
  });

  test("routines already on a planned day aren't added twice, and upcoming ones are listed", () => {
    const d = data({ routines: [weekdays, everyDay] });
    const friday = "2026-11-20";
    d.days[friday] = { tasks: [makeTask({ title: "Read", routineID: everyDay.id })], edited: false };
    expect(upcomingRoutines(d, friday).map((r) => r.title)).toEqual(["Deep work"]);
    rollover(d, friday);
    expect(d.days[friday].tasks.map((t) => t.title)).toEqual(["Deep work", "Read"]);
  });

  test("schedule summaries", () => {
    expect(scheduleSummary(makeRoutine("x", 1, [0, 1, 2, 3, 4, 5, 6]))).toBe("Every day");
    expect(scheduleSummary(makeRoutine("x", 1, [4, 3, 2, 1, 0]))).toBe("Weekdays");
    expect(scheduleSummary(makeRoutine("x", 1, [6, 5]))).toBe("Weekends");
    expect(scheduleSummary(makeRoutine("x", 1, []))).toBe("Paused, no days picked");
    expect(scheduleSummary(makeRoutine("x", 1, [0, 2, 4]))).toBe("Mon, Wed, Fri");
  });
});

describe("The Mac app's file", () => {
  const macJSON = readFileSync(new URL("./fixtures/mac-demo.json", import.meta.url), "utf8");

  test("reads every day, task and routine", () => {
    const d = decodeData(macJSON);
    const raw = JSON.parse(macJSON);
    expect(Object.keys(d.days).length).toBe(Object.keys(raw.days).length);
    expect(d.routines.length).toBe(raw.routines.length);
    expect(d.lastRolledDay).toBe(raw.lastRolledDay);
    expect(d.dayEndHour).toBe(raw.dayEndHour);
  });

  test("writes it back with the same content", () => {
    const raw = JSON.parse(macJSON);
    const again = JSON.parse(encodeData(decodeData(macJSON)));
    // Routine weekdays are a set: the Mac app writes them in any order.
    for (const r of raw.routines) r.weekdays.sort((a: number, b: number) => a - b);
    expect(again).toEqual(raw);
  });

  test("new ids look like the Mac app's", () => {
    expect(makeTask({ title: "x" }).id).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
  });

  test("empty optionals are left out, not written as null", () => {
    const d = data();
    addTask(d, "Plain", "2026-11-18", "2026-11-18");
    const json = encodeData(d);
    expect(json).not.toContain("null");
    expect(json).not.toContain("routineID");
    expect(json).not.toContain("carriedFrom");
    expect(json).not.toContain("lastRolledDay");
    expect(json).not.toContain('"tray"');
  });

  test.each([
    ["not JSON", "{"],
    ["missing days", '{"version":1,"routines":[],"dayEndHour":4}'],
    ["bad day key", '{"version":1,"days":{"2026-02-30":{"tasks":[],"edited":false}},"routines":[],"dayEndHour":4}'],
    ["bad id", '{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"x","title":"a","stars":1,"done":false}],"edited":false}},"routines":[],"dayEndHour":4}'],
    ["text for a number", '{"version":1,"days":{},"routines":[],"dayEndHour":"4"}'],
    ["missing done", '{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"A20DF68D-F65C-4201-AC53-DC8E46EC3FBD","title":"a","stars":1}],"edited":false}},"routines":[],"dayEndHour":4}'],
  ])("refuses a damaged file (%s)", (_name, json) => {
    expect(() => decodeData(json)).toThrow();
  });

  test("fields from a newer Mac app are kept through edits and saves", () => {
    const json = JSON.stringify({
      version: 1, dayEndHour: 4, lastRolledDay: "2026-11-18", syncToken: "abc",
      routines: [{ id: "10000000-0000-4000-8000-000000000001", title: "Read", stars: 1, weekdays: [0], color: "teal" }],
      days: { "2026-11-18": { edited: false, mood: 3, tasks: [{ id: "A20DF68D-F65C-4201-AC53-DC8E46EC3FBD", title: "a", stars: 1, done: false, note: "keep me" }] } },
    });
    const d = decodeData(json);
    toggleTask(d, "A20DF68D-F65C-4201-AC53-DC8E46EC3FBD", "2026-11-18", "2026-11-18");
    renameTask(d, "A20DF68D-F65C-4201-AC53-DC8E46EC3FBD", "2026-11-18", "b", "2026-11-18");
    const back = JSON.parse(encodeData(d));
    expect(back.syncToken).toBe("abc");
    expect(back.routines[0].color).toBe("teal");
    expect(back.days["2026-11-18"].mood).toBe(3);
    expect(back.days["2026-11-18"].tasks[0]).toMatchObject({ note: "keep me", title: "b", done: true });
  });

  test("accepts null for empty optionals and lowercase ids", () => {
    const d = decodeData(
      '{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"a20df68d-f65c-4201-ac53-dc8e46ec3fbd","title":"a","stars":1,"done":false,"routineID":null}],"edited":false,"tray":null}},"routines":[],"dayEndHour":4,"lastRolledDay":null}',
    );
    expect(d.days["2026-11-18"].tasks[0].id).toBe("A20DF68D-F65C-4201-AC53-DC8E46EC3FBD");
    expect(d.lastRolledDay).toBeUndefined();
    expect(d.days["2026-11-18"].tray).toBeUndefined();
  });
});
