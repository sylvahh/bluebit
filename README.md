# Blue Bit

A personal macOS habit tracker. Every day gets its own ruled sheet in the menu bar. Tasks carry 1–3 stars, and checking them off earns a score out of 10. Scores color a calendar, roll up into week reports, and give each month a letter grade.

The design spec is `design/prototype.html` (published as a clickable prototype). `PRODUCT.md` holds the product principles.

## Layout

| Path | What it is |
|---|---|
| `BlueBitCore/` | Swift package with all the rules: days, scoring, grades, week numbers, rollover, carry-over. Fully unit-tested. |
| `BlueBit/` | The SwiftUI app: menu bar note, main window (Today, Calendar, Routines, Settings), store and palette. |
| `project.yml` | XcodeGen spec that generates `BlueBit.xcodeproj`. |
| `scripts/make-icon.swift` | Renders the app icon. |
| `windows/` | Blue Bit for Windows (Tauri 2: Rust + React). Same rules and the same data file format. See `windows/README.md`. |

## Build and run

```sh
brew install xcodegen          # once
xcodegen generate              # after adding or removing files
open BlueBit.xcodeproj         # or build from the terminal:
xcodebuild -project BlueBit.xcodeproj -scheme BlueBit -configuration Release -derivedDataPath build/dd build
cp -R "build/dd/Build/Products/Release/Blue Bit.app" /Applications/
```

Run the rule tests with `cd BlueBitCore && swift test`.

Requires macOS 14 or later.

## Data

Everything is saved as JSON in `~/Library/Application Support/Blue Bit/data.json` (Settings → Show in Finder). Saves are atomic. If the file ever can't be read, it's moved aside as `data-unreadable-<date>.json` and the app starts fresh rather than overwriting it.

## Rules (as designed)

- **Day score:** stars done ÷ stars planned × 10, one decimal.
- **Day end:** configurable, default 04:00. A 1 am check-off counts for the day you were still living.
- **New day:** that weekday's routines are added, and unfinished tasks from the last sheet wait in a tray ("2 from yesterday · Bring back · Dismiss"). Nothing moves until you bring it. Days the app wasn't running stay empty.
- **Past days** can be corrected from the calendar and are marked edited. **Future days** can be planned; they can't be checked off early.
- **Week average** and **month grade** count finished days only; empty days never count. Grades: A 8.5+, B 7+, C 5.5+, D 4+, F below. A–C use the blue scale, D is yellow, F is red.
- Week numbers are ISO 8601 (Monday to Sunday).

## Developer launch options

- `-seedDemo` uses a separate `data-demo.json` filled with example data. Real data is never touched.
