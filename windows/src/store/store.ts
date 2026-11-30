// One window's view of Blue Bit: the data (kept in sync by SyncedData), the day being lived,
// and what the window is showing. Port of BlueBit/Support/Store.swift.

import type { Day, MonthKey } from "../core/day";
import { isLateNight, logicalToday, monthOf, sameMonth, addMonths } from "../core/day";
import { decodeData } from "../core/codec";
import {
  addRoutine, addTask, bringBack, deleteRoutine, dismissTray, parseTaskInput, removeTask, renameTask,
  rollover, setStars, toggleTask, updateRoutine,
} from "../core/logic";
import type { BlueBitData, DaySheet, Routine } from "../core/model";
import type { Backend, DataChanged, Section } from "./backend";
import type { Edit } from "./sync";
import { SyncedData } from "./sync";

export interface Snapshot {
  data: BlueBitData;
  /** The day being lived, which only changes at the configured day end. */
  today: Day;
  /** Between midnight and the day end, when the clock already shows tomorrow. */
  lateNight: boolean;
  selectedDay: Day;
  displayMonth: MonthKey;
  section: Section;
  /** The saved file couldn't be read and was set aside (main window shows it once). */
  loadProblem: string | null;
  /** A change couldn't be saved. */
  saveProblem: string | null;
  path: string;
}

const CLOCK_INTERVAL_MS = 30_000;

export class Store {
  private snap: Snapshot;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;

  private constructor(
    readonly backend: Backend,
    private readonly sync: SyncedData,
    init: { today: Day; lateNight: boolean; loadProblem: string | null; path: string },
  ) {
    this.snap = {
      data: sync.data,
      today: init.today,
      lateNight: init.lateNight,
      selectedDay: init.today,
      displayMonth: monthOf(init.today),
      section: "calendar",
      loadProblem: init.loadProblem,
      saveProblem: null,
      path: init.path,
    };
    sync.onUpdate = () => {
      const dayEndBefore = this.snap.data.dayEndHour;
      this.set({ data: sync.data });
      // The other window may have changed when the day ends, which can change "today".
      if (sync.data.dayEndHour !== dayEndBefore) this.refreshDay();
    };
    sync.onProblem = (message) => this.set({ saveProblem: message });
  }

  /** Loads the data, prepares today's sheet if the day has turned over, and starts the clock. */
  static async open(backend: Backend, options: { now?: () => Date; seed?: (now: Date) => BlueBitData } = {}): Promise<Store> {
    const now = options.now ?? (() => new Date());
    // Listen before loading, so a save by the other window in between isn't missed.
    const early: DataChanged[] = [];
    let sync: SyncedData | null = null;
    await backend.onDataChanged((e) => (sync ? sync.receive(e) : early.push(e)));
    const loaded = await backend.load();
    sync = new SyncedData(backend, decodeData(loaded.json), loaded.revision);
    for (const e of early) sync.receive(e); // older ones are ignored by revision
    if (loaded.seedDemo && options.seed) {
      const demo = options.seed(now());
      sync.apply((d) => {
        Object.assign(d, structuredClone(demo));
      });
    }
    const t = now();
    const today = logicalToday(t, sync.data.dayEndHour);
    const store = new Store(backend, sync, {
      today,
      lateNight: isLateNight(t, sync.data.dayEndHour),
      loadProblem: loaded.problem,
      path: loaded.path,
    });
    store.now = now;
    store.rollIfNeeded(today);
    return store;
  }

  now: () => Date = () => new Date();

  // MARK: Subscription (for React's useSyncExternalStore)

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Snapshot => this.snap;

  private set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  /** Resolves when every change so far has been saved (or refused). */
  settled(): Promise<void> {
    return this.sync.settled();
  }

  // MARK: Clock

  /** Re-reads the clock every 30 s and whenever the window comes back into view. */
  startClock(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.refreshDay(), CLOCK_INTERVAL_MS);
    const refresh = () => this.refreshDay();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refresh();
    });
  }

  /** Re-reads the clock. Prepares a new sheet when the day has turned over. */
  refreshDay(): void {
    const t = this.now();
    const dayEnd = this.snap.data.dayEndHour;
    const late = isLateNight(t, dayEnd);
    const today = logicalToday(t, dayEnd);
    const s = this.snap;
    if (today === s.today) {
      if (late !== s.lateNight) this.set({ lateNight: late });
      return;
    }
    const followToday = s.selectedDay === s.today;
    if (today > s.today) this.rollIfNeeded(today);
    this.set({
      today,
      lateNight: late,
      ...(followToday ? { selectedDay: today, displayMonth: monthOf(today) } : {}),
    });
  }

  private rollIfNeeded(today: Day): void {
    const last = this.sync.data.lastRolledDay;
    if (last !== undefined && today <= last) return;
    this.change((d) => void rollover(d, today));
  }

  private change(edit: Edit): void {
    this.sync.apply(edit);
  }

  /**
   * "Today" for a change the person is making. The clock is re-read first: after the computer
   * wakes up past the day end, a check-off must land on the new day's sheet, not yesterday's,
   * even before the 30-second clock tick or a focus event has noticed.
   */
  private todayNow(): Day {
    this.refreshDay();
    return this.snap.today;
  }

  // MARK: Reading

  sheet(day: Day): DaySheet | undefined {
    return this.snap.data.days[day];
  }

  // MARK: Tasks (each edit captures today, like the Mac app's `let t = today`)

  toggle(id: string, day: Day): void {
    const t = this.todayNow();
    this.change((d) => void toggleTask(d, id, day, t));
  }

  setStars(id: string, day: Day, stars?: number): void {
    const t = this.todayNow();
    this.change((d) => setStars(d, id, day, t, stars));
  }

  remove(id: string, day: Day): void {
    const t = this.todayNow();
    this.change((d) => removeTask(d, id, day, t));
  }

  rename(id: string, day: Day, text: string): void {
    const t = this.todayNow();
    const task = this.snap.data.days[day]?.tasks.find((x) => x.id === id);
    const parsed = parseTaskInput(text);
    if (!task || !parsed) return;
    // Skip the save when nothing would change (leaving the edit field without typing).
    const setsStars = parsed.title !== text.trim();
    if (task.title === parsed.title && (!setsStars || task.stars === parsed.stars)) return;
    this.change((d) => void renameTask(d, id, day, text, t));
  }

  /** Returns false (and changes nothing) for blank input. */
  addTask(raw: string, day: Day): boolean {
    if (parseTaskInput(raw) === null) return false;
    const t = this.todayNow();
    this.change((d) => void addTask(d, raw, day, t));
    return true;
  }

  bringBack(id?: string): void {
    const t = this.todayNow();
    this.change((d) => bringBack(d, t, id));
  }

  dismissTray(): void {
    const t = this.todayNow();
    this.change((d) => dismissTray(d, t));
  }

  // MARK: Routines

  /** Adds a routine and returns its id, so the screen can focus its name. */
  addRoutine(): string {
    let id = "";
    this.change((d) => {
      id = addRoutine(d).id;
    });
    return id;
  }

  updateRoutine(r: Routine): void {
    this.change((d) => updateRoutine(d, r));
  }

  deleteRoutine(id: string): void {
    this.change((d) => deleteRoutine(d, id));
  }

  // MARK: Settings and navigation

  setDayEnd(hour: number): void {
    const h = Math.min(6, Math.max(0, Math.round(hour)));
    this.change((d) => {
      d.dayEndHour = h;
    });
    this.refreshDay();
  }

  select(day: Day): void {
    const m = monthOf(day);
    this.set({ selectedDay: day, ...(sameMonth(m, this.snap.displayMonth) ? {} : { displayMonth: m }) });
  }

  showMonth(offset: number): void {
    this.set({ displayMonth: addMonths(this.snap.displayMonth, offset) });
  }

  showToday(): void {
    this.set({ displayMonth: monthOf(this.snap.today), selectedDay: this.snap.today });
  }

  setSection(section: Section): void {
    this.set({ section });
  }

  clearLoadProblem(): void {
    this.set({ loadProblem: null });
  }

  clearSaveProblem(): void {
    this.set({ saveProblem: null });
  }
}
