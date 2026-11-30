# Blue Bit for Windows

The Windows version of Blue Bit. It works like the Mac app: today's ruled sheet opens from an icon in the taskbar corner (next to the clock), and the main window has Today, Calendar, Routines and Settings. The rules, scores, grades and the saved file are the same as on the Mac.

## Install

1. Download `Blue Bit_1.0.0_x64-setup.exe` from the latest **Windows build** run on GitHub (Actions tab, artifact `blue-bit-windows-installer`).
2. Run it. The installer isn't signed, so Windows SmartScreen may say "Windows protected your PC". Choose **More info**, then **Run anyway**.
3. Blue Bit opens its main window and puts its icon in the taskbar corner. Windows 11 hides new icons behind the **^** arrow at first. To keep it visible, drag it from there onto the taskbar, or turn it on under Settings > Personalization > Taskbar > Other system tray icons.

Closing the main window keeps Blue Bit running in the taskbar corner. To quit, right-click its icon and choose **Quit Blue Bit**. To have it start when you sign in, turn on **Open Blue Bit when you sign in** in Settings.

## Using it

- **Click the icon** to open today's sheet. Click anywhere else, or press Esc, to put it away.
- **Type a task** on the empty line and press Enter. End it with `!!` or `!!!` for 2 or 3 stars.
- **Keyboard on a task** (click beside it or use the arrow keys): Space checks it, Enter edits, 1/2/3 sets the stars, Delete removes, ↑/↓ moves, N jumps to the empty line.
- **The title** ("Today ⌄") opens a small calendar to look at or fill in another day.
- **The icon fills up** as today's score rises, and hovering it shows the score.

## Your data

Everything is saved in `%APPDATA%\Blue Bit\data.json` (Settings > Show in File Explorer), written safely after every change. If the file is ever damaged, Blue Bit keeps it as `data-unreadable-<date>.json` and starts fresh instead of overwriting it.

The file uses the same format as the Mac app's `~/Library/Application Support/Blue Bit/data.json`. To bring your Mac history over, quit Blue Bit on Windows, copy the Mac file over the Windows one, and start Blue Bit again. The two copies don't sync on their own.

## How it's built

[Tauri 2](https://v2.tauri.app): a small Rust program (`src-tauri/`) owns the data file, the taskbar icon and two windows, and both windows run the same React + TypeScript code (`src/`).

| Path | What it is |
|---|---|
| `src/core/` | The rules, ported line by line from the Mac app's `BlueBitCore`, with all 27 of its tests plus more. |
| `src/store/` | Each window's copy of the data and how it stays in step with the other window (`sync.ts`). |
| `src/ui/` | The screens: the note, calendar, routines and settings. |
| `src-tauri/src/` | The Rust side: file safety (`store.rs`), the file format check (`schema.rs`), where the note opens (`position.rs`), the taskbar icon (`glyph.rs`), sign-in start (`autostart.rs`). |
| `e2e/` | Interface tests that click and type through both windows in a browser. |

### Develop

Needs Node 22 and Rust (`rustup`). On a Mac, development runs use a separate `Blue Bit Windows Dev` folder so they never touch the Mac app's data.

```sh
npm install
npm test                 # rules and sync tests
npx playwright test      # interface tests (uses installed Chrome; PW_CHANNEL=msedge on Windows)
cd src-tauri && cargo test
npx tauri dev            # run the app
npx tauri build          # Windows installer (on Windows)
```

Launch options for testing: `--seed-demo` fills a separate `data-demo.json` with example data, and `--show-panel` opens the note on its own for screenshots. `npx vite` alone runs the windows in a browser with a stand-in for the Rust side (`src/dev/mockBackend.ts`): open `/index.html` and `/panel.html`, or `/index.html?seedDemo` for example data.

The GitHub workflow `.github/workflows/windows.yml` runs all the tests on Windows, builds the installer, starts the built app, checks that it writes its file, and photographs it.
