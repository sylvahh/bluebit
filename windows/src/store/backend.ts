// The boundary between a window and the app process. In the real app these calls go to Rust
// (src-tauri/src/lib.rs). In a plain browser, for tests, src/dev/mockBackend.ts stands in.

export interface LoadResult {
  /** The data file's text, already checked against the schema. */
  json: string;
  revision: number;
  /** Set when the saved file couldn't be read and was set aside. */
  problem: string | null;
  /** Full path of data.json, for Settings. */
  path: string;
  /** True only for the main window's first load with --seed-demo. */
  seedDemo: boolean;
}

export interface CommitResult {
  /** False when another window saved first; `json` and `revision` are then the newer data. */
  ok: boolean;
  revision: number;
  json: string | null;
  /** The change was kept, but writing the file failed (for example, a full disk). */
  saveError: string | null;
}

export interface DataChanged {
  json: string;
  revision: number;
}

export type Section = "today" | "calendar" | "routines" | "settings";

export interface Navigate {
  section: Section;
  day: string | null;
}

export interface Backend {
  /** "main" or "panel". */
  readonly label: string;
  load(): Promise<LoadResult>;
  commit(json: string, base: number): Promise<CommitResult>;
  onDataChanged(cb: (e: DataChanged) => void): Promise<() => void>;
  /** Panel only: the panel was just shown or hidden. */
  onPanelShown(cb: () => void): Promise<() => void>;
  onPanelHidden(cb: () => void): Promise<() => void>;
  /** Main only: the panel asked to show a section (and a day). */
  onNavigate(cb: (n: Navigate) => void): Promise<() => void>;
  /** Panel only: the content's height in CSS pixels, so the window can fit it. */
  panelResize(height: number): Promise<void>;
  hidePanel(): Promise<void>;
  /** Main only: the page has drawn, so the window can be shown without a blank flash. */
  ready(): Promise<void>;
  openMain(nav: Navigate): Promise<void>;
  revealDataFile(): Promise<void>;
  getAutostart(): Promise<boolean>;
  setAutostart(on: boolean): Promise<boolean>;
}
