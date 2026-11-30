// Starts a window: picks the backend (the Rust process, or the browser stand-in for tests),
// opens the store, and renders.

import { StrictMode } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import type { Backend } from "./store/backend";
import { Store } from "./store/store";
import { StoreContext } from "./ui/context";
import "./ui/styles.css";

declare global {
  interface Window {
    __blueBitStore?: Store;
  }
}

/** Text you can type in, where the right-click menu (cut, copy, paste) is useful. */
function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

/**
 * The windows are web views, but should feel like an app: no browser right-click menu (Back,
 * Refresh, Print...) except where you can type, and no browser shortcuts that reload the window
 * or open print and find bars.
 */
function behaveLikeAnApp(): void {
  document.addEventListener("contextmenu", (e) => {
    if (!isEditable(e.target) && !window.getSelection()?.toString()) e.preventDefault();
  });
  document.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const browserKey = key === "f5" || key === "f3" || key === "f7" || key === "f12"
      || (ctrl && ["r", "p", "f", "g", "u", "s", "j", "h", "o", "n", "l", "d"].includes(key))
      || (ctrl && e.shiftKey && ["i", "c", "r"].includes(key));
    if (browserKey) e.preventDefault();
  });
}

export async function boot(label: "main" | "panel", app: ReactNode): Promise<Store> {
  document.body.classList.add(label);
  if (isTauri() && import.meta.env.PROD) behaveLikeAnApp();
  let backend: Backend;
  if (isTauri()) {
    const { tauriBackend } = await import("./store/tauriBackend");
    backend = tauriBackend();
  } else {
    const { mockBackend } = await import("./dev/mockBackend");
    backend = mockBackend(label);
  }
  const { demoData } = await import("./dev/demoSeed");
  const store = await Store.open(backend, { seed: demoData });
  if (!isTauri()) window.__blueBitStore = store; // lets browser tests wait for saves
  store.startClock();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <StoreContext.Provider value={store}>{app}</StoreContext.Provider>
    </StrictMode>,
  );
  return store;
}

export function showStartupError(error: unknown): void {
  console.error("Blue Bit couldn't start", error);
  const root = document.getElementById("root");
  if (root) {
    root.textContent = `Blue Bit couldn't start: ${String(error)}`;
    root.setAttribute("style", "padding:20px;font:13px system-ui");
  }
}
