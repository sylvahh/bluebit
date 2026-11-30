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
    // A plain file on the same origin, so the stand-in's database can be filled before the
    // app starts.
    await page.goto("/src/core/fixtures/mac-demo.json");
    await page.evaluate(async (json) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("bluebit-mock", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(json, "data");
        tx.objectStore("kv").put(0, "rev");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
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
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("bluebit-mock", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const json = await new Promise<string | undefined>((resolve, reject) => {
      const req = db.transaction("kv", "readonly").objectStore("kv").get("data");
      req.onsuccess = () => resolve(req.result as string | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return JSON.parse(json ?? "{}");
  });
}
