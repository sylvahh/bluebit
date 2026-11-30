// The main window: sidebar (Today, Calendar, Routines, Settings) and the chosen screen.
// Port of RootView, TodayScreen, RoutinesScreen and SettingsScreen in BlueBit/Views.

import { useEffect, useRef, useState } from "react";
import type { Routine } from "../core/model";
import { scheduleSummary } from "../core/model";
import { WEEKDAY_LETTER, WEEKDAY_LONG } from "../core/day";
import type { Section } from "../store/backend";
import { CalendarHeaderActions, CalendarScreen, calendarTitle } from "./Calendar";
import { useSnapshot, useStore } from "./context";
import { IconCalendar, IconPlus, IconRepeat, IconSliders, IconToday, IconX, Star } from "./icons";
import { Note } from "./Note";

const NAV: { section: Section; label: string; icon: React.ReactNode }[] = [
  { section: "today", label: "Today", icon: <IconToday /> },
  { section: "calendar", label: "Calendar", icon: <IconCalendar /> },
  { section: "routines", label: "Routines", icon: <IconRepeat /> },
];

export function MainApp() {
  const store = useStore();
  const snap = useSnapshot();
  const [newRoutine, setNewRoutine] = useState<string | null>(null);

  useEffect(() => {
    let off: (() => void) | undefined;
    void store.backend.onNavigate((nav) => {
      store.setSection(nav.section);
      if (nav.day) store.select(nav.day);
    }).then((f) => (off = f));
    return () => off?.();
  }, [store]);

  const section = snap.section;
  const title = section === "today" ? "Today"
    : section === "calendar" ? calendarTitle(snap.displayMonth)
      : section === "routines" ? "Routines" : "Settings";

  useEffect(() => {
    document.title = `${title} · Blue Bit`;
  }, [title]);

  const navButton = (item: { section: Section; label: string; icon: React.ReactNode }) => (
    <button
      key={item.section}
      type="button"
      className="nav-item"
      aria-current={section === item.section ? "page" : undefined}
      onClick={() => store.setSection(item.section)}
    >
      {item.icon}
      {item.label}
    </button>
  );

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Blue Bit">
        {NAV.map(navButton)}
        <div className="gap" />
        {navButton({ section: "settings", label: "Settings", icon: <IconSliders /> })}
      </nav>
      <main className="content">
        <header className="content-head">
          <h1>{title}</h1>
          {section === "calendar" && <CalendarHeaderActions />}
          {section === "routines" && (
            <button type="button" className="toolbar-btn" onClick={() => setNewRoutine(store.addRoutine())}>
              <IconPlus size={12} /> New routine
            </button>
          )}
        </header>
        {snap.saveProblem && (
          <div className="banner" role="alert">
            <span>{snap.saveProblem}</span>
            <button type="button" className="toolbar-btn" onClick={() => store.clearSaveProblem()}>OK</button>
          </div>
        )}
        <div className="content-body scroll-quiet">
          {section === "today" && (
            <div className="today-page">
              <div className="card">
                <Note key={snap.today} day={snap.today} scope="page" />
              </div>
            </div>
          )}
          {section === "calendar" && <CalendarScreen />}
          {section === "routines" && (
            <RoutinesScreen
              focusId={newRoutine}
              onFocused={() => setNewRoutine(null)}
              onAdd={() => setNewRoutine(store.addRoutine())}
            />
          )}
          {section === "settings" && <SettingsScreen />}
        </div>
      </main>
      {snap.loadProblem && <LoadProblem message={snap.loadProblem} onClose={() => store.clearLoadProblem()} />}
    </div>
  );
}

// MARK: Routines

function RoutinesScreen(props: { focusId: string | null; onFocused: () => void; onAdd: () => void }) {
  const snap = useSnapshot();
  const routines = snap.data.routines;
  return (
    <div className="routines-page">
      <p>Routines are added to each new sheet on the days you pick. Changes start with the next sheet.</p>
      {routines.length === 0 ? (
        <div className="routine-empty">
          <h2>No routines yet</h2>
          <p>
            Add one for anything you do on set days, like a workout on Monday, Wednesday and Friday. It will appear on
            those days’ sheets by itself.
          </p>
          <button type="button" className="primary-btn" style={{ marginTop: 6 }} onClick={props.onAdd}>New routine</button>
        </div>
      ) : (
        <div className="routine-list">
          {routines.map((r) => (
            <RoutineRow key={r.id} routine={r} autoFocus={r.id === props.focusId} onFocused={props.onFocused} />
          ))}
        </div>
      )}
    </div>
  );
}

function RoutineRow({ routine, autoFocus, onFocused }: { routine: Routine; autoFocus: boolean; onFocused: () => void }) {
  const store = useStore();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!autoFocus) return;
    input.current?.focus();
    input.current?.select();
    onFocused();
  }, [autoFocus, onFocused]);

  const update = (patch: Partial<Routine>) => store.updateRoutine({ ...routine, ...patch });

  return (
    <div className="routine-row">
      <div className="routine-name">
        <input
          ref={input}
          value={routine.title}
          spellCheck={false}
          autoComplete="off"
          placeholder="Routine name"
          aria-label="Routine name"
          onChange={(e) => update({ title: e.target.value })}
        />
        <span className="summary">{scheduleSummary(routine)}</span>
      </div>
      <button
        type="button"
        className="stars"
        title="Weight: click to change"
        aria-label={`Weight: ${routine.stars} of 3 stars`}
        onClick={() => update({ stars: (routine.stars % 3) + 1 })}
      >
        {[1, 2, 3].map((i) => (
          <Star key={i} className={i <= routine.stars ? "on" : "off"} />
        ))}
      </button>
      <div className="weekday-toggles" role="group" aria-label="Days">
        {WEEKDAY_LETTER.map((letter, i) => {
          const on = routine.weekdays.includes(i);
          return (
            <button
              type="button"
              key={i}
              className="weekday-toggle"
              aria-pressed={on}
              aria-label={WEEKDAY_LONG[i]}
              onClick={() =>
                update({ weekdays: on ? routine.weekdays.filter((d) => d !== i) : [...routine.weekdays, i].sort((a, b) => a - b) })
              }
            >
              {letter}
            </button>
          );
        })}
      </div>
      <button type="button" className="remove" title="Delete routine" aria-label={`Delete ${routine.title}`} onClick={() => store.deleteRoutine(routine.id)}>
        <IconX size={10} />
      </button>
    </div>
  );
}

// MARK: Settings

function SettingsScreen() {
  const store = useStore();
  const snap = useSnapshot();
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [autostartError, setAutostartError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    store.backend.getAutostart().then(
      (on) => live && setAutostart(on),
      () => live && setAutostart(false),
    );
    return () => {
      live = false;
    };
  }, [store]);

  const toggleAutostart = async () => {
    if (autostart === null) return;
    try {
      setAutostart(await store.backend.setAutostart(!autostart));
      setAutostartError(null);
    } catch (e) {
      setAutostartError(`Windows didn't allow that change (${String(e)}).`);
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-group">
        <div className="settings-item">
          <div className="label">
            <div>Day ends at</div>
            <div className="hint">Tasks you check off before this time count for the previous day.</div>
          </div>
          <select
            aria-label="Day ends at"
            value={snap.data.dayEndHour}
            onChange={(e) => store.setDayEnd(Number(e.target.value))}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>{h === 0 ? "00:00 (midnight)" : `${String(h).padStart(2, "0")}:00`}</option>
            ))}
          </select>
        </div>
        <div className="settings-item">
          <div className="label"><div>Week starts on</div></div>
          <span className="value">Monday</span>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-item">
          <div className="label">
            <div id="autostart-label">Open Blue Bit when you sign in</div>
            <div className="hint">{autostartError ?? "It starts quietly in the taskbar corner, ready when you click its icon."}</div>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={autostart === true}
            aria-labelledby="autostart-label"
            disabled={autostart === null}
            onClick={toggleAutostart}
          />
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-item">
          <div className="label">
            <div>Saved in</div>
            <div className="hint">{snap.path}</div>
          </div>
          <button type="button" className="toolbar-btn" onClick={() => void store.backend.revealDataFile()}>
            Show in File Explorer
          </button>
        </div>
      </div>
    </div>
  );
}

// MARK: Load problem

function LoadProblem({ message, onClose }: { message: string; onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), []);
  return (
    <div className="dialog-scrim">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="load-title" aria-describedby="load-text">
        <h2 id="load-title">Saved data couldn’t be read</h2>
        <p id="load-text">{message}</p>
        <div className="actions">
          <button ref={ok} type="button" className="primary-btn" onClick={onClose}>OK</button>
        </div>
      </div>
    </div>
  );
}
