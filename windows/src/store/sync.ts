// Keeps one window's copy of the data in step with the app process, which holds the master copy
// and writes it to disk. Both windows (the taskbar note and the main window) run their own copy.
//
// Every change is an edit function, as in the Mac app's `change { ... }`. An edit is applied
// locally at once, so the window responds immediately, then sent with the revision it was based
// on. If the other window saved in between, the process answers with the newer data and the
// unsent edits are replayed on top of it. Commits and incoming updates run one at a time through
// a single queue, so an update can never arrive half-way through a commit and get applied twice.

import { cloneData, decodeData, encodeData } from "../core/codec";
import type { BlueBitData } from "../core/model";
import { withIds } from "../core/model";
import type { Backend, DataChanged } from "./backend";

export type Edit = (draft: BlueBitData) => void;

interface PendingEdit {
  edit: Edit;
  /** Ids the edit created the first time, reused on replay so it still means the same tasks. */
  ids: string[];
}

const MAX_RETRIES = 20;

export class SyncedData {
  private confirmed: BlueBitData;
  private revision: number;
  private pending: PendingEdit[] = [];
  private current: BlueBitData;
  private queue: Promise<void> = Promise.resolve();
  private flushQueued = false;

  /** Called whenever `data` changes (local edit, replay, or another window's save). */
  onUpdate: () => void = () => {};
  /** Called when a change couldn't be kept, or the file couldn't be written. null clears it. */
  onProblem: (message: string | null) => void = () => {};

  constructor(private readonly backend: Pick<Backend, "commit">, data: BlueBitData, revision: number) {
    this.confirmed = data;
    this.current = data;
    this.revision = revision;
  }

  get data(): BlueBitData {
    return this.current;
  }

  /** True while edits are waiting to be saved (for tests). */
  get busy(): boolean {
    return this.pending.length > 0 || this.flushQueued;
  }

  apply(edit: Edit): void {
    const entry: PendingEdit = { edit, ids: [] };
    const next = cloneData(this.current);
    withIds(entry.ids, () => edit(next));
    this.pending.push(entry);
    this.current = next;
    this.onUpdate();
    this.scheduleFlush();
  }

  /** Another window saved. Queued behind any commit in flight. */
  receive(e: DataChanged): void {
    this.enqueue(async () => {
      if (e.revision <= this.revision) return;
      this.confirmed = decodeData(e.json);
      this.revision = e.revision;
      this.current = this.replay();
      this.onUpdate();
    });
  }

  /** Resolves once everything queued so far has been handled (for tests and shutdown). */
  settled(): Promise<void> {
    return this.queue;
  }

  private scheduleFlush(): void {
    if (this.flushQueued) return;
    this.flushQueued = true;
    this.enqueue(() => this.flush());
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((error: unknown) => {
      console.error("Blue Bit: sync failed", error);
      this.dropPending(`Blue Bit couldn't save that change (${String(error)}).`);
    });
  }

  private async flush(): Promise<void> {
    this.flushQueued = false;
    let attempts = 0;
    while (this.pending.length > 0) {
      if (++attempts > MAX_RETRIES) throw new Error("the other window kept saving at the same moment");
      const count = this.pending.length;
      const sent = this.current;
      const result = await this.backend.commit(encodeData(sent), this.revision);
      if (result.ok) {
        this.confirmed = sent;
        this.revision = result.revision;
        this.pending.splice(0, count);
        this.onProblem(result.saveError ? `Blue Bit couldn't write its file: ${result.saveError}` : null);
      } else {
        if (result.json === null) throw new Error("the app sent no data with a conflict");
        this.confirmed = decodeData(result.json);
        this.revision = result.revision;
        this.current = this.replay();
        this.onUpdate();
      }
    }
  }

  private dropPending(message: string): void {
    this.pending = [];
    this.current = this.confirmed;
    this.onProblem(message);
    this.onUpdate();
  }

  private replay(): BlueBitData {
    const d = cloneData(this.confirmed);
    for (const p of this.pending) withIds(p.ids, () => p.edit(d));
    return d;
  }
}
