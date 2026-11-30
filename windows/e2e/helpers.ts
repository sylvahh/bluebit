import type { Page } from "@playwright/test";

/** Wednesday 18 November 2026, 10:00 local time. */
export const WED_10AM = new Date(2026, 10, 18, 10, 0, 0);

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function task(n: number, title: string, stars = 1, done = false, extra: Record<string, unknown> = {}) {
  return { id: ID(n), title, stars, done, ...extra };
}

export function dataWith(days: Record<string, unknown>, more: Record<string, unknown> = {}): string {
  return JSON.stringify({ version: 1, days, routines: [], dayEndHour: 4, ...more });
}

/**
 * Puts `json` in the stand-in process's storage, then opens `path`. The clock is fixed at `now`
 * (and can be moved on with page.clock).
 */
export async function open(page: Page, path: string, opts: { json?: string; now?: Date } = {}) {
  await page.clock.install({ time: opts.now ?? WED_10AM });
  if (opts.json !== undefined) {
    // A plain file on the same origin, so localStorage can be set before the app starts.
    await page.goto("/src/core/fixtures/mac-demo.json");
    await page.evaluate((json) => {
      localStorage.setItem("bluebit.mock.data", json);
      localStorage.setItem("bluebit.mock.rev", "0");
    }, opts.json);
  }
  await page.goto(path);
  await page.locator(".note").first().waitFor();
}

/** Opens the taskbar note at its real width. */
export async function openPanel(page: Page, opts: { json?: string; now?: Date } = {}) {
  await page.setViewportSize({ width: 340, height: 700 });
  await open(page, "/panel.html", opts);
}

/** The stand-in process's saved data, once every change made so far has been saved. */
export async function savedJSON(page: Page): Promise<any> {
  return page.evaluate(async () => {
    await window.__blueBitStore?.settled();
    return JSON.parse(localStorage.getItem("bluebit.mock.data") ?? "{}");
  });
}
