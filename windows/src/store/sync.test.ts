// Two windows saving through one process, with the network-like delays that cause trouble:
// replies arriving late, other windows' updates arriving before a reply, and failures.

import { describe, expect, test } from "vitest";
import { decodeData, encodeData } from "../core/codec";
import { addTask, toggleTask } from "../core/logic";
import { emptyData } from "../core/model";
import type { CommitResult, DataChanged } from "./backend";
import { SyncedData } from "./sync";

const DAY = "2026-11-18";

/** Stands in for the Rust process: one master copy, a revision, and broadcasts to other windows. */
class FakeProcess {
  json = encodeData(emptyData());
  revision = 0;
  commits = 0;
  windows: { label: string; sync: SyncedData; inbox: DataChanged[]; held: (() => void)[]; hold: boolean }[] = [];
  failNext = false;

  window(label: string) {
    const entry = { label, sync: null as unknown as SyncedData, inbox: [] as DataChanged[], held: [] as (() => void)[], hold: false };
    const backend = {
      commit: (json: string, base: number): Promise<CommitResult> => {
        this.commits++;
        let result: CommitResult;
        if (this.failNext) {
          this.failNext = false;
          return Promise.reject(new Error("refused"));
        }
        if (base !== this.revision) {
          result = { ok: false, revision: this.revision, json: this.json, saveError: null };
        } else {
          decodeData(json); // the process validates every save
          this.json = json;
          this.revision++;
          result = { ok: true, revision: this.revision, json: null, saveError: null };
          for (const w of this.windows) if (w !== entry) w.inbox.push({ json, revision: this.revision });
        }
        // A held window gets its reply only when the test releases it.
        return new Promise((resolve) => {
          if (entry.hold) entry.held.push(() => resolve(result));
          else resolve(result);
        });
      },
    };
    entry.sync = new SyncedData(backend, decodeData(this.json), this.revision);
    this.windows.push(entry);
    return entry;
  }

  /** Delivers queued broadcasts to a window. */
  deliver(w: { sync: SyncedData; inbox: DataChanged[] }) {
    for (const e of w.inbox.splice(0)) w.sync.receive(e);
  }

  release(w: { held: (() => void)[]; hold: boolean }) {
    w.hold = false;
    for (const r of w.held.splice(0)) r();
  }

  titles(): string[] {
    return decodeData(this.json).days[DAY]?.tasks.map((t) => t.title) ?? [];
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const titlesOf = (s: SyncedData) => s.data.days[DAY]?.tasks.map((t) => t.title) ?? [];

describe("Syncing between windows", () => {
  test("a change is saved and shows at once", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    a.sync.apply((d) => void addTask(d, "Groceries", DAY, DAY));
    expect(titlesOf(a.sync)).toEqual(["Groceries"]); // before the save finishes
    await a.sync.settled();
    expect(p.titles()).toEqual(["Groceries"]);
    expect(p.revision).toBe(1);
  });

  test("typing fast while a save is in flight keeps every change, in order", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    a.hold = true;
    a.sync.apply((d) => void addTask(d, "one", DAY, DAY));
    await flush();
    a.sync.apply((d) => void addTask(d, "two", DAY, DAY));
    a.sync.apply((d) => void addTask(d, "three", DAY, DAY));
    p.release(a);
    await a.sync.settled();
    await flush();
    await a.sync.settled();
    expect(p.titles()).toEqual(["one", "two", "three"]);
    expect(p.commits).toBe(2);
    expect(a.sync.busy).toBe(false);
  });

  test("both windows changing at the same moment keeps both changes", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    const b = p.window("panel");
    a.sync.apply((d) => void addTask(d, "from main", DAY, DAY));
    b.sync.apply((d) => void addTask(d, "from panel", DAY, DAY));
    await Promise.all([a.sync.settled(), b.sync.settled()]);
    p.deliver(a);
    p.deliver(b);
    await Promise.all([a.sync.settled(), b.sync.settled()]);
    expect(p.titles().sort()).toEqual(["from main", "from panel"]);
    expect(titlesOf(a.sync)).toEqual(p.titles());
    expect(titlesOf(b.sync)).toEqual(p.titles());
  });

  test("an update that overtakes a reply is not applied twice", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    const b = p.window("panel");
    // The panel saves, but its reply is held back.
    b.hold = true;
    b.sync.apply((d) => void addTask(d, "panel task", DAY, DAY));
    await flush();
    // The main window hears about it and saves on top.
    p.deliver(a);
    await a.sync.settled();
    a.sync.apply((d) => void addTask(d, "main task", DAY, DAY));
    await a.sync.settled();
    // The main window's update reaches the panel before the panel's own reply.
    p.deliver(b);
    p.release(b);
    await b.sync.settled();
    await flush();
    await b.sync.settled();
    expect(p.titles()).toEqual(["panel task", "main task"]);
    expect(titlesOf(b.sync)).toEqual(["panel task", "main task"]);
  });

  test("a replayed edit keeps the ids it made, so later edits still find the task", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    const b = p.window("panel");
    b.sync.apply((d) => void addTask(d, "other", DAY, DAY));
    await b.sync.settled();
    // The main window hasn't heard yet: its add and toggle are based on the old revision.
    a.hold = true;
    let id = "";
    a.sync.apply((d) => { id = addTask(d, "mine", DAY, DAY)!.id; });
    const before = id;
    a.sync.apply((d) => void toggleTask(d, before, DAY, DAY));
    p.release(a);
    await a.sync.settled();
    await flush();
    await a.sync.settled();
    const saved = decodeData(p.json).days[DAY].tasks;
    const mine = saved.find((t) => t.title === "mine")!;
    expect(mine.id).toBe(before);
    expect(mine.done).toBe(true);
    expect(saved.map((t) => t.title)).toEqual(["other", "mine"]);
  });

  test("old updates are ignored", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    a.sync.apply((d) => void addTask(d, "new", DAY, DAY));
    await a.sync.settled();
    a.sync.receive({ json: encodeData(emptyData()), revision: 0 });
    await a.sync.settled();
    expect(titlesOf(a.sync)).toEqual(["new"]);
  });

  test("a change the process refuses is rolled back and reported", async () => {
    const p = new FakeProcess();
    const a = p.window("main");
    const problems: (string | null)[] = [];
    a.sync.onProblem = (m) => problems.push(m);
    p.failNext = true;
    a.sync.apply((d) => void addTask(d, "lost", DAY, DAY));
    expect(titlesOf(a.sync)).toEqual(["lost"]);
    await a.sync.settled();
    expect(titlesOf(a.sync)).toEqual([]);
    expect(problems.at(-1)).toContain("couldn't save");
    // The next change works again.
    a.sync.apply((d) => void addTask(d, "kept", DAY, DAY));
    await a.sync.settled();
    expect(p.titles()).toEqual(["kept"]);
  });
});
