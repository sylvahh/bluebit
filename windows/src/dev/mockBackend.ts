// A stand-in for the Rust process when the windows run in a plain browser (for tests and design
// work). Each window is a browser tab, so they really do run separately, like the real app.
//
// The master copy lives in IndexedDB: its read-write transactions are atomic across tabs, so a
// commit's "check the revision, then write" can't interleave with another tab's. (localStorage
// can't do this: each tab's process sees other tabs' writes only after a delay.) A
// BroadcastChannel tells the other tab about saves, like Rust's "data-changed" event.
//
// Test hooks on window.__blueBitMock: panelHeight, hidden, opened, show(), hide().
// Tests seed and read the data with the functions in e2e/helpers.ts, which use the same database.

import { decodeData, encodeData } from "../core/codec";
import { emptyData } from "../core/model";
import type { Backend, CommitResult, DataChanged, LoadResult, Navigate } from "../store/backend";

export const MOCK_DB = "bluebit-mock";
const STORE = "kv";
const AUTOSTART_KEY = "bluebit.mock.autostart";

interface MockHooks {
  panelHeight: number;
  hidden: number;
  opened: Navigate[];
  /** Simulate the process showing or hiding the panel. */
  show(): void;
  hide(): void;
}

declare global {
  interface Window {
    __blueBitMock?: MockHooks;
  }
}

type Message =
  | { kind: "data"; from: string; e: DataChanged }
  | { kind: "navigate"; to: string; nav: Navigate };

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MOCK_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs `body` in one transaction and resolves with its result once the transaction commits. */
function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, body: (s: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let value: T;
    body(tx.objectStore(STORE), (v) => (value = v));
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function readBoth(s: IDBObjectStore, then: (json: string, revision: number) => void): void {
  const data = s.get("data");
  const rev = s.get("rev");
  rev.onsuccess = () => then((data.result as string | undefined) ?? encodeData(emptyData()), (rev.result as number | undefined) ?? 0);
}

export function mockBackend(label: string): Backend {
  const channel = new BroadcastChannel("bluebit-mock");
  const shownCbs: (() => void)[] = [];
  const hiddenCbs: (() => void)[] = [];
  const navCbs: ((n: Navigate) => void)[] = [];
  const dataCbs: ((e: DataChanged) => void)[] = [];
  const db = openDB();

  channel.onmessage = (m: MessageEvent<Message>) => {
    const msg = m.data;
    if (msg.kind === "data" && msg.from !== label) dataCbs.forEach((cb) => cb(msg.e));
    if (msg.kind === "navigate" && msg.to === label) navCbs.forEach((cb) => cb(msg.nav));
  };

  const hooks: MockHooks = {
    panelHeight: 0,
    hidden: 0,
    opened: [],
    show: () => shownCbs.forEach((cb) => cb()),
    hide: () => hiddenCbs.forEach((cb) => cb()),
  };
  window.__blueBitMock = hooks;

  const listen = <T>(list: T[], cb: T) => {
    list.push(cb);
    return Promise.resolve(() => void list.splice(list.indexOf(cb), 1));
  };

  return {
    label,
    async load(): Promise<LoadResult> {
      const { json, revision } = await transact<{ json: string; revision: number }>(await db, "readonly", (s, done) =>
        readBoth(s, (json, revision) => done({ json, revision })),
      );
      const seedDemo = label === "main" && new URLSearchParams(location.search).has("seedDemo");
      return { json, revision, problem: null, path: "C:\\Users\\you\\AppData\\Roaming\\Blue Bit\\data.json", seedDemo };
    },
    async commit(json, base): Promise<CommitResult> {
      decodeData(json); // like the process, refuse anything that isn't valid data
      const result = await transact<CommitResult>(await db, "readwrite", (s, done) =>
        readBoth(s, (current, revision) => {
          if (base !== revision) return done({ ok: false, revision, json: current, saveError: null });
          if (json === current) return done({ ok: true, revision, json: null, saveError: null });
          s.put(json, "data");
          s.put(revision + 1, "rev");
          done({ ok: true, revision: revision + 1, json: null, saveError: null });
        }),
      );
      if (result.ok && result.revision !== base) {
        channel.postMessage({ kind: "data", from: label, e: { json, revision: result.revision } } satisfies Message);
      }
      return result;
    },
    onDataChanged: (cb) => listen(dataCbs, cb),
    onPanelShown: (cb) => listen(shownCbs, cb),
    onPanelHidden: (cb) => listen(hiddenCbs, cb),
    onNavigate: (cb) => listen(navCbs, cb),
    async panelResize(height) {
      hooks.panelHeight = height;
    },
    async hidePanel() {
      hooks.hidden += 1;
      hooks.hide();
    },
    async ready() {},
    async openMain(nav) {
      hooks.opened.push(nav);
      channel.postMessage({ kind: "navigate", to: "main", nav } satisfies Message);
    },
    async revealDataFile() {},
    async getAutostart() {
      return localStorage.getItem(AUTOSTART_KEY) === "1";
    },
    async setAutostart(on) {
      localStorage.setItem(AUTOSTART_KEY, on ? "1" : "0");
      return on;
    },
  };
}
