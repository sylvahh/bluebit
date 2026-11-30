// The real backend: calls into the Rust process (src-tauri/src/lib.rs).
// Events are listened to on this window only; Rust sends each event to the window it is for.

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { Backend, CommitResult, DataChanged, LoadResult, Navigate } from "./backend";

export function tauriBackend(): Backend {
  const win = getCurrentWebviewWindow();
  const on = <T>(event: string, cb: (payload: T) => void) => win.listen<T>(event, (e) => cb(e.payload));
  return {
    label: win.label,
    load: () => invoke<LoadResult>("load"),
    commit: (json, base) => invoke<CommitResult>("commit", { json, base }),
    onDataChanged: (cb) => on<DataChanged>("data-changed", cb),
    onPanelShown: (cb) => on<null>("panel-shown", () => cb()),
    onPanelHidden: (cb) => on<null>("panel-hidden", () => cb()),
    onNavigate: (cb) => on<Navigate>("navigate", cb),
    panelResize: (height) => invoke("panel_resize", { height }),
    hidePanel: () => invoke("hide_panel"),
    ready: () => invoke("main_ready"),
    openMain: (nav) => invoke("open_main", { section: nav.section, day: nav.day }),
    revealDataFile: () => invoke("reveal_data_file"),
    getAutostart: () => invoke<boolean>("get_autostart"),
    setAutostart: (enabled) => invoke<boolean>("set_autostart", { enabled }),
  };
}
