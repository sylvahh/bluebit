// The taskbar note, driven with mouse and keyboard.

import { expect, test } from "@playwright/test";
import { dataWith, openPanel, savedJSON, task } from "./helpers";

const rows = (page: import("@playwright/test").Page) => page.locator(".task-row");
const add = (page: import("@playwright/test").Page) => page.getByPlaceholder("Add a task…");

test("adding, checking and finishing a day", async ({ page }) => {
  await openPanel(page);
  await expect(page.getByText("A clean sheet. Write what today needs.")).toBeVisible();
  await expect(page.locator(".note-title")).toHaveText("Today");
  await expect(add(page)).toBeFocused();

  await add(page).fill("Pay rent !!");
  await add(page).press("Enter");
  await expect(add(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(".task-title")).toHaveText("Pay rent");
  await expect(rows(page).first().locator(".stars .on")).toHaveCount(2);
  await expect(page.locator(".note-sub")).toHaveText("18 November · 0.0 of 10");

  await add(page).fill("Groceries");
  await add(page).press("Enter");
  await rows(page).nth(1).getByRole("checkbox").click();
  await expect(page.locator(".note-sub")).toHaveText("18 November · 3.3 of 10");
  await rows(page).first().getByRole("checkbox").click();
  await expect(page.locator(".note-sub")).toHaveText("18 November · 10 of 10");
  await expect(page.getByText("Day complete.")).toBeVisible();

  const saved = await savedJSON(page);
  const sheet = saved.days["2026-11-18"];
  expect(sheet.tasks.map((t: { title: string }) => t.title)).toEqual(["Pay rent", "Groceries"]);
  expect(sheet.tasks.every((t: { done: boolean }) => t.done)).toBe(true);
  expect(sheet.edited).toBe(false);
  expect(saved.lastRolledDay).toBe("2026-11-18");
});

test("blank input adds nothing", async ({ page }) => {
  await openPanel(page);
  await add(page).fill("   ");
  await add(page).press("Enter");
  await expect(rows(page)).toHaveCount(0);
});

test("keyboard: move, check, weigh, edit, cancel and remove", async ({ page }) => {
  await openPanel(page, {
    json: dataWith(
      { "2026-11-18": { tasks: [task(1, "One"), task(2, "Two"), task(3, "Three")], edited: false } },
      { lastRolledDay: "2026-11-18" },
    ),
  });
  await add(page).focus();
  await page.keyboard.press("ArrowUp");
  await expect(rows(page).nth(2)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(rows(page).nth(1)).toBeFocused();

  await page.keyboard.press(" ");
  await expect(rows(page).nth(1).getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("3");
  await expect(rows(page).nth(1).locator(".stars .on")).toHaveCount(3);

  // Enter edits; Esc cancels without closing the note.
  await page.keyboard.press("Enter");
  const edit = page.getByLabel("Edit task");
  await expect(edit).toBeFocused();
  await page.keyboard.type(" more");
  await page.keyboard.press("Escape");
  await expect(rows(page).nth(1).locator(".task-title")).toHaveText("Two");
  await expect(rows(page).nth(1)).toBeFocused();
  expect(await page.evaluate(() => window.__blueBitMock!.hidden)).toBe(0);

  // Enter again, then save with Enter. Trailing "!" resets the stars to 1.
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.type(", second !");
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(1).locator(".task-title")).toHaveText("Two, second");
  await expect(rows(page).nth(1).locator(".stars .on")).toHaveCount(1);
  await expect(rows(page).nth(1)).toBeFocused();

  // Delete removes and moves to the next row.
  await page.keyboard.press("Delete");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(1)).toBeFocused();
  await expect(rows(page).nth(1).locator(".task-title")).toHaveText("Three");

  await page.keyboard.press("ArrowDown");
  await expect(add(page)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("n");
  await expect(add(page)).toBeFocused();
});

test("clicking a title edits it, clicking away saves", async ({ page }) => {
  await openPanel(page, {
    json: dataWith({ "2026-11-18": { tasks: [task(1, "Aply for jobs", 3)], edited: false } }, { lastRolledDay: "2026-11-18" }),
  });
  await rows(page).first().locator(".task-title").click();
  const edit = page.getByLabel("Edit task");
  await expect(edit).toHaveValue("Aply for jobs");
  await edit.fill("Apply for jobs");
  await page.locator(".note-sub").click();
  await expect(rows(page).first().locator(".task-title")).toHaveText("Apply for jobs");
  await expect(rows(page).first().locator(".stars .on")).toHaveCount(3);
  expect((await savedJSON(page)).days["2026-11-18"].tasks[0].title).toBe("Apply for jobs");
});

test("stars cycle with clicks and the remove button works", async ({ page }) => {
  await openPanel(page, {
    json: dataWith({ "2026-11-18": { tasks: [task(1, "A")], edited: false } }, { lastRolledDay: "2026-11-18" }),
  });
  const row = rows(page).first();
  await row.hover();
  await row.locator(".stars").click();
  await expect(row.locator(".stars .on")).toHaveCount(2);
  await row.locator(".stars").click();
  await row.locator(".stars").click();
  await expect(row.locator(".stars .on")).toHaveCount(1);
  await row.getByRole("button", { name: "Remove A" }).click();
  await expect(rows(page)).toHaveCount(0);
});

test("a long list scrolls with no scroll bar over the checkboxes", async ({ page }) => {
  const tasks = Array.from({ length: 14 }, (_, i) => task(i + 1, `Task ${i + 1}`));
  await openPanel(page, {
    json: dataWith({ "2026-11-18": { tasks, edited: false } }, { lastRolledDay: "2026-11-18" }),
  });
  const list = page.locator(".task-list.scrolls");
  await expect(list).toBeVisible();
  const m = await list.evaluate((el) => ({
    scrollable: el.scrollHeight > el.clientHeight,
    height: el.clientHeight,
    barWidth: (el as HTMLElement).offsetWidth - el.clientWidth,
    sideways: el.scrollWidth - el.clientWidth,
    style: getComputedStyle(el).scrollbarWidth,
  }));
  expect(m.scrollable).toBe(true);
  expect(m.height).toBe(9 * 41);
  expect(m.barWidth).toBe(0);
  expect(m.sideways).toBe(0); // the list can't scroll sideways
  expect(m.style).toBe("none");

  // Scroll to the end and check the last box: nothing sits on top of it.
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const box = rows(page).last().getByRole("checkbox");
  const hit = await box.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(".check") === el;
  });
  expect(hit).toBe(true);
  await box.click();
  await expect(box).toHaveAttribute("aria-checked", "true");
  expect(await list.evaluate((el) => el.scrollLeft)).toBe(0);

  // The checkboxes line up with the add line's right edge, as in a short list.
  const boxRight = await box.evaluate((el) => el.querySelector(".box")!.getBoundingClientRect().right);
  const addRight = await add(page).evaluate((el) => el.getBoundingClientRect().right);
  expect(Math.abs(addRight - 2 - boxRight)).toBeLessThan(2);

  // Keyboard focus scrolls the focused row into view.
  await add(page).focus();
  for (let i = 0; i < 14; i++) await page.keyboard.press("ArrowUp");
  await expect(rows(page).first()).toBeFocused();
  expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
});

test("Esc puts the note away", async ({ page }) => {
  await openPanel(page);
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__blueBitMock!.hidden)).toBe(1);
});

test("the note reports its height so the window fits it", async ({ page }) => {
  await openPanel(page);
  const first = await page.evaluate(() => window.__blueBitMock!.panelHeight);
  const root = await page.locator(".panel-root").evaluate((el) => Math.ceil(el.getBoundingClientRect().height));
  expect(first).toBe(root);
  await add(page).fill("Something");
  await add(page).press("Enter");
  await expect.poll(() => page.evaluate(() => window.__blueBitMock!.panelHeight)).toBeGreaterThan(first);
});

test("day picker: another day, back to today, and reset when put away", async ({ page }) => {
  await openPanel(page, {
    json: dataWith(
      {
        "2026-11-16": { tasks: [task(1, "Monday thing", 1, true)], edited: false },
        "2026-11-20": { tasks: [task(2, "Dentist", 2)], edited: false },
      },
      { lastRolledDay: "2026-11-18" },
    ),
  });
  await page.getByRole("button", { name: "Today. Pick another day" }).click();
  await expect(page.locator(".picker")).toBeVisible();
  await page.getByRole("button", { name: "Monday 16 November" }).click();
  await expect(page.locator(".picker")).toHaveCount(0);
  await expect(page.locator(".note-title")).toHaveText("Monday");
  await expect(page.locator(".note-sub")).toHaveText("16 November · 10 of 10");
  await expect(page.getByPlaceholder("Add something you did…")).toBeVisible();

  await page.getByRole("button", { name: "Back to today" }).click();
  await expect(page.locator(".note-title")).toHaveText("Today");

  // A future day can't be checked off.
  await page.getByRole("button", { name: "Today. Pick another day" }).click();
  await page.getByRole("button", { name: "Friday 20 November" }).click();
  await expect(page.locator(".note-sub")).toHaveText("20 November · planned");
  await expect(rows(page).first().getByRole("checkbox")).toBeDisabled();

  // Putting the note away brings it back to today.
  await page.evaluate(() => window.__blueBitMock!.hide());
  await expect(page.locator(".note-title")).toHaveText("Today");
});

test("carry-over tray: bring one back, then dismiss the rest", async ({ page }) => {
  await openPanel(page, {
    json: dataWith(
      { "2026-11-17": { tasks: [task(1, "Invoice", 2), task(2, "Fix bike light"), task(3, "Done", 1, true)], edited: false } },
      { lastRolledDay: "2026-11-17" },
    ),
  });
  await expect(page.locator(".tray .count")).toHaveText("2 from yesterday");
  await page.getByRole("button", { name: "Bring back Invoice" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(".task-title")).toHaveAttribute("title", "Brought back from Tuesday · Click to edit");
  await expect(page.locator(".tray .count")).toHaveText("1 from yesterday");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.locator(".tray")).toHaveCount(0);
  const saved = await savedJSON(page);
  expect(saved.days["2026-11-18"].tray).toBeUndefined();
  expect(saved.days["2026-11-18"].tasks[0].carriedFrom).toBe("2026-11-17");
});

test("late at night the sheet still belongs to the day before", async ({ page }) => {
  await openPanel(page, { now: new Date(2026, 10, 19, 1, 30) });
  await expect(page.locator(".note-sub")).toHaveText("18 November");
  await expect(page.getByText("Still Wednesday until 04:00")).toBeVisible();
});

test("the day turns over while the note is open", async ({ page }) => {
  await openPanel(page, {
    now: new Date(2026, 10, 19, 3, 50),
    json: dataWith({ "2026-11-18": { tasks: [task(1, "Unfinished")], edited: false } }, { lastRolledDay: "2026-11-18" }),
  });
  await expect(page.locator(".note-sub")).toHaveText("18 November · 0.0 of 10");
  await page.clock.runFor(15 * 60 * 1000);
  await expect(page.locator(".note-sub")).toHaveText("19 November");
  await expect(page.locator(".tray .count")).toHaveText("1 from yesterday");
  expect((await savedJSON(page)).lastRolledDay).toBe("2026-11-19");
});

test("the open button asks for the main window on the right screen", async ({ page }) => {
  await openPanel(page);
  await page.getByRole("button", { name: "Open Blue Bit" }).click();
  expect(await page.evaluate(() => window.__blueBitMock!.opened)).toEqual([{ section: "today", day: null }]);
});

test("on a short screen the note scrolls inside its window and the add line stays reachable", async ({ page }) => {
  const tasks = Array.from({ length: 12 }, (_, i) => task(i + 1, `Task ${i + 1}`));
  const leftover = Array.from({ length: 6 }, (_, i) => task(20 + i, `Left over ${i + 1}`));
  await openPanel(page, {
    json: dataWith(
      { "2026-11-17": { tasks: leftover, edited: false }, "2026-11-18": { tasks, edited: false } },
      { lastRolledDay: "2026-11-17" },
    ),
  });
  // The process caps the window at the screen's height; here the "screen" is 480 px.
  await page.setViewportSize({ width: 340, height: 480 });
  const scroller = page.locator(".panel-scroll");
  expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await scroller.evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth)).toBe(0);
  // Moving focus to the add line (Tab, a click, or the note opening) brings it into view.
  await page.locator(".note-sub").click();
  await page.getByPlaceholder("Add a task…").focus();
  await expect(page.getByPlaceholder("Add a task…")).toBeInViewport();
  // And typing into it while it's out of view scrolls back to it.
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  await page.keyboard.type("Still reachable");
  await expect(page.getByPlaceholder("Add a task…")).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator(".task-row")).toHaveCount(13);
});
