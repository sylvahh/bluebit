// A stand-in for the Rust process when the windows run in a plain browser (for tests and design
// work). Each window is a browser tab, so they really do run separately, like the real app:
// the master copy lives in localStorage, a Web Lock makes commits atomic, and a
// BroadcastChannel tells the other tab about saves.
//
// Test hooks on window.__blueBitMock: reset(json?), json(), panelHeight, hidden, opened.

import { decodeData, encodeData } from "../core/codec";
import { emptyData } from "../core/model";
import type { Backend, CommitResult, DataChanged, LoadResult, Navigate } from "../store/backend";

const DATA_KEY = "bluebit.mock.data";
const REV_KEY = "bluebit.mock.rev";
const AUTOSTART_KEY = "bluebit.mock.autostart";

interface MockHooks {
  reset(json?: string): void;
  json(): string;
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

export function mockBackend(label: string): Backend {
  const channel = new BroadcastChannel("bluebit-mock");
  const shownCbs: (() => void)[] = [];
  const hiddenCbs: (() => void)[] = [];
  const navCbs: ((n: Navigate) => void)[] = [];
  const dataCbs: ((e: DataChanged) => void)[] = [];

  channel.onmessage = (m: MessageEvent<Message>) => {
    const msg = m.data;
    if (msg.kind === "data" && msg.from !== label) dataCbs.forEach((cb) => cb(msg.e));
    if (msg.kind === "navigate" && msg.to === label) navCbs.forEach((cb) => cb(msg.nav));
  };

  const read = () => ({
    json: localStorage.getItem(DATA_KEY) ?? encodeData(emptyData()),
    revision: Number(localStorage.getItem(REV_KEY) ?? "0"),
  });

  const hooks: MockHooks = {
    reset(json) {
      localStorage.setItem(DATA_KEY, json ?? encodeData(emptyData()));
      localStorage.setItem(REV_KEY, "0");
    },
    json: () => read().json,
    panelHeight: 0,
    hidden: 0,
    opened: [],
    show: () => shownCbs.forEach((cb) => cb()),
    hide: () => hiddenCbs.forEach((cb) => cb()),
  };
  window.__blueBitMock = hooks;

  return {
    label,
    async load(): Promise<LoadResult> {
      const seedDemo = label === "main" && new URLSearchParams(location.search).has("seedDemo");
      return { ...read(), problem: null, path: "C:\\Users\\you\\AppData\\Roaming\\Blue Bit\\data.json", seedDemo };
    },
    commit(json, base): Promise<CommitResult> {
      return navigator.locks.request("bluebit-mock-commit", () => {
        const cur = read();
        if (base !== cur.revision) return { ok: false, revision: cur.revision, json: cur.json, saveError: null };
        decodeData(json); // like the process, refuse anything that isn't valid data
        if (json === cur.json) return { ok: true, revision: cur.revision, json: null, saveError: null };
        const revision = cur.revision + 1;
        localStorage.setItem(DATA_KEY, json);
        localStorage.setItem(REV_KEY, String(revision));
        channel.postMessage({ kind: "data", from: label, e: { json, revision } } satisfies Message);
        return { ok: true, revision, json: null, saveError: null };
      });
    },
    onDataChanged: async (cb) => {
      dataCbs.push(cb);
      return () => dataCbs.splice(dataCbs.indexOf(cb), 1);
    },
    onPanelShown: async (cb) => {
      shownCbs.push(cb);
      return () => shownCbs.splice(shownCbs.indexOf(cb), 1);
    },
    onPanelHidden: async (cb) => {
      hiddenCbs.push(cb);
      return () => hiddenCbs.splice(hiddenCbs.indexOf(cb), 1);
    },
    onNavigate: async (cb) => {
      navCbs.push(cb);
      return () => navCbs.splice(navCbs.indexOf(cb), 1);
    },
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
