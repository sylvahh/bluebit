// The main window: calendar, hover labels, week report, routines, settings, and staying in
// step with the taskbar note (two tabs, like the two windows of the real app).

import { expect, test } from "@playwright/test";
import { WED_10AM, dataWith, open, openPanel, savedJSON, task } from "./helpers";

const MONTH = dataWith(
  {
    "2026-11-02": { tasks: [task(1, "A", 1, true)], edited: false },
    "2026-11-03": { tasks: [task(2, "B", 1, true), task(3, "C", 1, false)], edited: false },
    "2026-11-16": { tasks: [task(4, "D", 2, true), task(5, "E", 1, false, { carriedFrom: "2026-11-13" })], edited: false },
    "2026-11-17": { tasks: [task(6, "F", 1, true)], edited: true },
    "2026-11-18": { tasks: [task(7, "Today task")], edited: false },
    "2026-11-20": { tasks: [task(8, "Dentist", 2)], edited: false },
  },
  { lastRolledDay: "2026-11-18" },
);

test("calendar shows the month, grade and week report", async ({ page }) => {
  await open(page, "/index.html", { json: MONTH });
  await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText("November 2026");
  // Finished days: 10, 5, 6.7, 10 → average 7.9 → B.
  await expect(page.locator(".grade-badge")).toHaveText("B");
  await expect(page.locator(".grade-title")).toHaveText("November so far");
  await expect(page.locator(".grade-sub")).toHaveText("7.9 average over 4 days. Final grade when the month ends.");
  await expect(page.locator(".week-report h2")).toHaveText("Week 47 · 16–22 Nov");
  await expect(page.locator(".week-lines .lead")).toHaveText("8.4 average over 2 scored days.");
  await expect(page.getByText("Carried over most:")).toContainText("E.");
  // The selected day (today) is ringed; a planned day has its dot.
  await expect(page.getByRole("button", { name: /^Wed 18 Nov/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Fri 20 Nov · planned" }).locator(".dot")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Tue 17 Nov · 10 of 10 · edited" })).toBeVisible();
});

test("week hover label is drawn on top of the day's note, not under it", async ({ page }) => {
  await open(page, "/index.html", { json: MONTH });
  const week = page.getByRole("img", { name: "Week 47 · average 8.4 of 10" });
  await week.hover();
  const tip = page.locator(".tip");
  await expect(tip).toHaveText("Week 47 · average 8.4 of 10");
  const t = await tip.boundingBox();
  const card = await page.locator(".calendar-note").boundingBox();
  expect(t && card).toBeTruthy();
  // It reaches over the card's edge and is fully inside the window.
  expect(t!.x + t!.width).toBeGreaterThan(card!.x);
  expect(t!.x).toBeGreaterThanOrEqual(0);
  expect(t!.x + t!.width).toBeLessThanOrEqual(1160);
  // It sits in the top layer, above every card.
  const onTop = await tip.evaluate((el) => el.parentElement === document.body && getComputedStyle(el).position === "fixed" && Number(getComputedStyle(el).zIndex) > 0);
  expect(onTop).toBe(true);
  await page.screenshot({ path: "e2e/shots/week-tip.png" });
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
});

test("day hover labels and the grade scale", async ({ page }) => {
  await open(page, "/index.html", { json: MONTH });
  await page.getByRole("button", { name: /^Mon 2 Nov/ }).hover();
  await expect(page.locator(".tip")).toHaveText("Mon 2 Nov · 10 of 10");
  await page.locator(".grade-badge").hover();
  await expect(page.locator(".tip")).toHaveText("A 8.5+ · B 7+ · C 5.5+ · D 4+ · F below 4");
});

test("picking a past day and correcting it marks it edited", async ({ page }) => {
  await open(page, "/index.html", { json: MONTH });
  await page.getByRole("button", { name: /^Mon 2 Nov/ }).click();
  const note = page.locator(".calendar-note");
  await expect(note.locator(".note-title")).toHaveText("Monday");
  await note.getByPlaceholder("Add something you did…").fill("Forgot this");
  await note.getByPlaceholder("Add something you did…").press("Enter");
  await expect(note.locator(".note-sub")).toHaveText("2 November · 5.0 of 10 · edited");
  await expect.poll(async () => (await savedJSON(page)).days["2026-11-02"].edited).toBe(true);
});

test("month navigation with buttons and keys", async ({ page }) => {
  await open(page, "/index.html", { json: MONTH });
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.locator(".content-head h1")).toHaveText("December 2026");
  await expect(page.locator(".grade-sub")).toHaveText("This month hasn’t started.");
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Control+ArrowLeft");
  await expect(page.locator(".content-head h1")).toHaveText("October 2026");
  await expect(page.locator(".grade-sub")).toHaveText("Nothing tracked in October.");
  await page.keyboard.press("Control+t");
  await expect(page.locator(".content-head h1")).toHaveText("November 2026");
});

test("the taskbar note and the main window stay in step", async ({ context }) => {
  const main = await context.newPage();
  await open(main, "/index.html", { json: MONTH });
  await main.getByRole("button", { name: "Today", exact: true }).first().click();
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 340, height: 700 });
  await panel.goto("/panel.html");
  await panel.locator(".note").waitFor();

  await panel.getByPlaceholder("Add a task…").fill("From the note");
  await panel.getByPlaceholder("Add a task…").press("Enter");
  const mainRows = main.locator(".today-page .task-row");
  await expect(mainRows).toHaveCount(2);
  await expect(mainRows.nth(1).locator(".task-title")).toHaveText("From the note");

  await mainRows.nth(1).getByRole("checkbox").click();
  await expect(panel.locator(".task-row").nth(1).getByRole("checkbox")).toHaveAttribute("aria-checked", "true");

  // Both edit at once: both changes survive.
  await Promise.all([
    panel.getByPlaceholder("Add a task…").fill("Panel again").then(() => panel.getByPlaceholder("Add a task…").press("Enter")),
    main.locator(".today-page").getByPlaceholder("Add a task…").fill("Main again").then(() => main.locator(".today-page").getByPlaceholder("Add a task…").press("Enter")),
  ]);
  await expect(mainRows).toHaveCount(4);
  await expect(panel.locator(".task-row")).toHaveCount(4);
  const titles = (await savedJSON(main)).days["2026-11-18"].tasks.map((t: { title: string }) => t.title);
  expect(titles.slice(0, 2)).toEqual(["Today task", "From the note"]);
  expect(titles.slice(2).sort()).toEqual(["Main again", "Panel again"]);
});

test("routines: add, name, schedule, weigh and delete", async ({ page }) => {
  await open(page, "/index.html");
  await page.getByRole("button", { name: "Routines" }).click();
  await expect(page.getByText("No routines yet")).toBeVisible();
  await page.getByRole("button", { name: "New routine" }).first().click();
  const name = page.getByLabel("Routine name");
  await expect(name).toBeFocused();
  await page.keyboard.type("Workout");
  await expect(name).toHaveValue("Workout");
  await expect(page.locator(".summary")).toHaveText("Every day");
  for (const d of ["Tuesday", "Thursday", "Saturday", "Sunday"]) await page.getByRole("button", { name: d }).click();
  await expect(page.locator(".summary")).toHaveText("Mon, Wed, Fri");
  await page.getByRole("button", { name: "Weight: 1 of 3 stars" }).click();
  await expect(page.getByRole("button", { name: "Weight: 2 of 3 stars" })).toBeVisible();
  const saved = await savedJSON(page);
  expect(saved.routines[0]).toMatchObject({ title: "Workout", stars: 2, weekdays: [0, 2, 4] });
  await page.getByRole("button", { name: "Delete Workout" }).click();
  await expect(page.getByText("No routines yet")).toBeVisible();
});

test("a routine shows up on future days and is added when the day comes", async ({ page }) => {
  await open(page, "/index.html", {
    json: dataWith({}, {
      lastRolledDay: "2026-11-18",
      routines: [{ id: "10000000-0000-4000-8000-000000000001", title: "Workout", stars: 2, weekdays: [3] }],
    }),
  });
  await page.getByRole("button", { name: /^Thu 19 Nov/ }).click();
  await expect(page.locator(".upcoming-item")).toHaveText("Workout");
  await page.clock.runFor(24 * 60 * 60 * 1000);
  await page.getByRole("button", { name: "Today", exact: true }).first().click();
  await expect(page.locator(".today-page .task-title")).toHaveText("Workout");
});

test("settings: day end and sign-in", async ({ page }) => {
  await open(page, "/index.html");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Day ends at").selectOption("2");
  await expect.poll(async () => (await savedJSON(page)).dayEndHour).toBe(2);
  const sw = page.getByRole("switch", { name: "Open Blue Bit when you sign in" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("C:\\Users\\you\\AppData\\Roaming\\Blue Bit\\data.json")).toBeVisible();
});

test("screenshots for review (light and dark)", async ({ browser }) => {
  for (const scheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1160, height: 780 } });
    const page = await context.newPage();
    await page.clock.install({ time: WED_10AM });
    await page.goto("/index.html?seedDemo");
    await page.locator(".note").first().waitFor();
    await page.screenshot({ path: `e2e/shots/calendar-${scheme}.png` });
    await page.getByRole("button", { name: "Routines" }).click();
    await page.screenshot({ path: `e2e/shots/routines-${scheme}.png` });
    await page.getByRole("button", { name: "Settings" }).click();
    await page.screenshot({ path: `e2e/shots/settings-${scheme}.png` });
    const panel = await context.newPage();
    await openPanel(panel);
    await panel.screenshot({ path: `e2e/shots/panel-${scheme}.png`, fullPage: true });
    await context.close();
  }
});
