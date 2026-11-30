// A day's sheet as a ruled note: centered day title, plain tasks on rule lines, a small checkbox
// on the right, and the next empty line for writing a task. Port of BlueBit/Views/NoteView.swift.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Day, MonthKey } from "../core/day";
import {
  addDays, addMonths, monthDays, monthOf, parts, weekday, MONTH_LONG, WEEKDAY_LETTER, WEEKDAY_LONG,
} from "../core/day";
import { formatScore, scoreBin, scoreOf, scoreOn, upcomingRoutines } from "../core/logic";
import type { TaskItem, Tray } from "../core/model";
import { isRoutineTask } from "../core/model";
import { useSnapshot, useStore } from "./context";
import { IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight, IconExpand, IconPlus, IconX, Star } from "./icons";

export type NoteScope = "panel" | "page" | "inspector";

/** More tasks than this and the taskbar note's list scrolls (like the Mac menu bar note). */
const PANEL_VISIBLE_ROWS = 9;

interface NoteProps {
  day: Day;
  scope: NoteScope;
  /** Taskbar note only: switch the note to another day (null = back to today). */
  onPickDay?: (day: Day | null) => void;
  /** Taskbar note only: changes each time the note is hidden, to close the day picker. */
  resetToken?: number;
  /** Lets the taskbar note put the cursor on the add line when it opens. */
  addInputRef?: React.RefObject<HTMLInputElement | null>;
}

export function Note({ day, scope, onPickDay, resetToken, addInputRef }: NoteProps) {
  const store = useStore();
  const snap = useSnapshot();
  const today = snap.today;
  const sheet = snap.data.days[day];
  const tasks = sheet?.tasks ?? [];
  const isToday = day === today;
  const isPast = day < today;
  const isFuture = day > today;

  const [draft, setDraft] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const ownAddRef = useRef<HTMLInputElement>(null);
  const addRef = addInputRef ?? ownAddRef;
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  /** A row to focus after the next render (used after removing a task). */
  const [focusAfter, setFocusAfter] = useState<string | "add" | null>(null);

  useEffect(() => setShowPicker(false), [resetToken]);

  useLayoutEffect(() => {
    if (focusAfter === null) return;
    if (focusAfter === "add") addRef.current?.focus();
    else rowRefs.current.get(focusAfter)?.focus();
    setFocusAfter(null);
  }, [focusAfter, addRef]);

  const focusRow = (id: string) => rowRefs.current.get(id)?.focus();
  const focusAdd = () => addRef.current?.focus();

  const moveFocus = (index: number, step: number) => {
    const target = index + step;
    if (target >= 0 && target < tasks.length) focusRow(tasks[target].id);
    else if (target >= tasks.length) focusAdd();
  };

  const removeAt = (index: number) => {
    const next = tasks[index + 1]?.id ?? tasks[index - 1]?.id ?? null;
    store.remove(tasks[index].id, day);
    setFocusAfter(next ?? "add");
  };

  const list = tasks.map((task, index) => (
    <TaskRow
      key={task.id}
      task={task}
      day={day}
      canCheck={!isFuture}
      rowRef={(el) => {
        if (el) rowRefs.current.set(task.id, el);
        else rowRefs.current.delete(task.id);
      }}
      onMove={(step) => moveFocus(index, step)}
      onRemove={() => removeAt(index)}
      onJumpToAdd={focusAdd}
    />
  ));

  const scrolls = scope === "panel" && tasks.length > PANEL_VISIBLE_ROWS;

  return (
    <div className="note">
      <NoteHeader
        day={day}
        scope={scope}
        pickerOpen={showPicker}
        onTogglePicker={onPickDay ? () => setShowPicker((v) => !v) : undefined}
        onBackToToday={onPickDay ? () => onPickDay(null) : undefined}
      />
      {showPicker && onPickDay && (
        <MiniMonthPicker
          selected={day}
          onPick={(picked) => {
            setShowPicker(false);
            onPickDay(picked === today ? null : picked);
          }}
        />
      )}
      {isToday && sheet?.tray && sheet.tray.tasks.length > 0 && <TrayView tray={sheet.tray} today={today} />}
      {scrolls ? (
        <div className="task-list scrolls scroll-quiet">{list}</div>
      ) : (
        <div className="task-list">{list}</div>
      )}
      <input
        ref={addRef}
        autoFocus={scope === "panel"}
        spellCheck={false}
        autoComplete="off"
        className="add-line"
        value={draft}
        placeholder={isPast ? "Add something you did…" : "Add a task…"}
        aria-label="Add a task. End with two or three exclamation marks for more stars."
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (store.addTask(draft, day)) setDraft("");
          } else if (e.key === "ArrowUp" && tasks.length > 0) {
            e.preventDefault();
            focusRow(tasks[tasks.length - 1].id);
          }
        }}
      />
      {tasks.length === 0 && (
        <div className="note-empty">
          {isToday ? "A clean sheet. Write what today needs." : isFuture ? "Nothing planned yet." : "Nothing was tracked this day."}
        </div>
      )}
      {isFuture && <Upcoming day={day} />}
    </div>
  );
}

// MARK: Header

function NoteHeader(props: {
  day: Day;
  scope: NoteScope;
  pickerOpen: boolean;
  onTogglePicker?: () => void;
  onBackToToday?: () => void;
}) {
  const { day, scope, pickerOpen, onTogglePicker, onBackToToday } = props;
  const store = useStore();
  const snap = useSnapshot();
  const today = snap.today;
  const sheet = snap.data.days[day];
  const isToday = day === today;
  const isFuture = day > today;
  const p = parts(day);
  const score = scoreOf(sheet);

  const bits = [`${p.day} ${MONTH_LONG[p.month - 1]}${p.year !== parts(today).year ? ` ${p.year}` : ""}`];
  if (!isFuture && score !== null) bits.push(`${formatScore(score)} of 10`);
  if (sheet?.edited) bits.push("edited");
  if (isFuture) bits.push("planned");
  const title = scope === "panel" && isToday ? "Today" : WEEKDAY_LONG[weekday(day)];

  const openMain = () => {
    void store.backend.openMain(isToday ? { section: "today", day: null } : { section: "calendar", day });
  };

  return (
    <div className="note-head">
      {onTogglePicker ? (
        <button
          type="button"
          className="note-title-btn"
          aria-expanded={pickerOpen}
          aria-label={`${title}. Pick another day`}
          title="Pick a day"
          onClick={onTogglePicker}
        >
          <span className="note-title" role="heading" aria-level={1}>{title}</span>
          <IconChevronDown className="chev" size={12} strokeWidth={2} />
        </button>
      ) : (
        <h1 className="note-title">{title}</h1>
      )}
      <div className="note-sub">{bits.join(" · ")}</div>
      {isToday && score === 10 ? (
        <div className="note-flag">Day complete.</div>
      ) : isToday && snap.lateNight ? (
        <div className="note-late">
          Still {WEEKDAY_LONG[weekday(day)]} until {String(snap.data.dayEndHour).padStart(2, "0")}:00
        </div>
      ) : null}
      {!isToday && onBackToToday && (
        <button type="button" className="link-btn strong" onClick={onBackToToday} style={{ marginTop: 2 }}>
          Back to today
        </button>
      )}
      {scope === "panel" && (
        <button
          type="button"
          className="quiet-btn note-open"
          style={{ width: 26, height: 26 }}
          title="Open Blue Bit"
          aria-label="Open Blue Bit"
          onClick={openMain}
        >
          <IconExpand size={12} />
        </button>
      )}
    </div>
  );
}

// MARK: Task row

function TaskRow(props: {
  task: TaskItem;
  day: Day;
  canCheck: boolean;
  rowRef: (el: HTMLDivElement | null) => void;
  onMove: (step: number) => void;
  onRemove: () => void;
  onJumpToAdd: () => void;
}) {
  const { task, day, canCheck, rowRef, onMove, onRemove, onJumpToAdd } = props;
  const store = useStore();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const rowEl = useRef<HTMLDivElement | null>(null);
  const editRef = useRef<HTMLInputElement>(null);
  /** Set when Enter or Esc already finished the edit, so the blur that follows does nothing. */
  const finished = useRef(false);

  useLayoutEffect(() => {
    if (editing) {
      finished.current = false;
      editRef.current?.focus();
      const len = editRef.current?.value.length ?? 0;
      editRef.current?.setSelectionRange(len, len);
    }
  }, [editing]);

  const startEditing = () => {
    setText(task.title);
    setEditing(true);
  };

  const finishEditing = (save: boolean, refocusRow: boolean) => {
    if (finished.current) return;
    finished.current = true;
    if (save) store.rename(task.id, day, text);
    setEditing(false);
    if (refocusRow) rowEl.current?.focus();
  };

  const hint = "Click to edit";
  const tip = isRoutineTask(task)
    ? `Routine · ${hint}`
    : task.carriedFrom
      ? `Brought back from ${WEEKDAY_LONG[weekday(task.carriedFrom)]} · ${hint}`
      : hint;

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Row shortcuts only apply when the row itself has focus, not its buttons or edit field.
    if (e.target !== e.currentTarget || editing || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key;
    let handled = true;
    if (key === " ") {
      if (canCheck) store.toggle(task.id, day);
    } else if (key === "Enter") startEditing();
    else if (key === "1" || key === "2" || key === "3") store.setStars(task.id, day, Number(key));
    else if (key === "Delete" || key === "Backspace") onRemove();
    else if (key === "ArrowUp") onMove(-1);
    else if (key === "ArrowDown") onMove(1);
    else if (key === "n" || key === "N") onJumpToAdd();
    else handled = false;
    if (handled) e.preventDefault();
  };

  return (
    <div
      ref={(el) => {
        rowEl.current = el;
        rowRef(el);
      }}
      className={`task-row${editing ? " editing" : ""}`}
      tabIndex={0}
      role="group"
      aria-label={task.title}
      onKeyDown={onKeyDown}
    >
      {editing ? (
        <input
          ref={editRef}
          className="task-edit"
          spellCheck={false}
          autoComplete="off"
          value={text}
          aria-label="Edit task"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              finishEditing(true, true);
            } else if (e.key === "Escape") {
              // Cancel the edit, and don't let Esc also close the taskbar note.
              e.preventDefault();
              e.stopPropagation();
              finishEditing(false, true);
            }
          }}
          onBlur={() => finishEditing(true, false)}
        />
      ) : (
        <span className={`task-title${task.done ? " done" : ""}`} title={tip} onClick={startEditing}>
          {task.title}
        </span>
      )}
      <StarsButton
        stars={task.stars}
        earned={task.done}
        className={task.stars > 1 ? "hide-empty" : "hide-empty reveal"}
        onClick={() => store.setStars(task.id, day)}
      />
      <button
        type="button"
        className="quiet-btn remove-btn reveal"
        tabIndex={-1}
        aria-label={`Remove ${task.title}`}
        onClick={onRemove}
      >
        <IconX size={10} />
      </button>
      <CheckBox on={task.done} enabled={canCheck} label={task.title} onToggle={() => store.toggle(task.id, day)} />
    </div>
  );
}

export function CheckBox(props: { on: boolean; enabled: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      className="check"
      tabIndex={-1}
      aria-checked={props.on}
      aria-label={props.label}
      disabled={!props.enabled}
      title={props.enabled ? undefined : "Check this off on the day"}
      onClick={props.onToggle}
    >
      <span className="box">
        <IconCheck />
      </span>
    </button>
  );
}

export function StarsButton(props: { stars: number; earned: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`stars${props.earned ? " earned" : ""} ${props.className ?? ""}`}
      tabIndex={-1}
      title="Weight: click to change"
      aria-label={`Weight: ${props.stars} of 3 stars`}
      onClick={props.onClick}
    >
      {[1, 2, 3].map((i) => (
        <Star key={i} className={i <= props.stars ? "on" : "off"} />
      ))}
    </button>
  );
}

// MARK: Carry-over tray

function TrayView({ tray, today }: { tray: Tray; today: Day }) {
  const store = useStore();
  const from = WEEKDAY_LONG[weekday(tray.from)];
  const when = tray.from === addDays(today, -1) ? "yesterday" : from;
  return (
    <section className="tray" aria-label="Unfinished tasks to bring back">
      <div className="tray-head">
        <span className="count">{tray.tasks.length} from {when}</span>
        <button type="button" className="link-btn strong" onClick={() => store.bringBack()}>Bring back</button>
        <button type="button" className="link-btn" title={`Leave them on ${from}'s sheet`} onClick={() => store.dismissTray()}>
          Dismiss
        </button>
      </div>
      {tray.tasks.map((t) => (
        <div className="tray-item" key={t.id}>
          <span className="title">{t.title}</span>
          <button type="button" className="quiet-btn" title="Bring back" aria-label={`Bring back ${t.title}`} onClick={() => store.bringBack(t.id)}>
            <IconPlus size={11} />
          </button>
          <div className="rule-dashed" />
        </div>
      ))}
    </section>
  );
}

function Upcoming({ day }: { day: Day }) {
  const snap = useSnapshot();
  const upcoming = upcomingRoutines(snap.data, day);
  if (upcoming.length === 0) return null;
  return (
    <div className="upcoming">
      <div className="upcoming-head">Routines will add</div>
      {upcoming.map((r) => (
        <div className="upcoming-item" key={r.id}>
          {r.title}
          <div className="rule-dashed" />
        </div>
      ))}
    </div>
  );
}

// MARK: Day picker (taskbar note)

function MiniMonthPicker({ selected, onPick }: { selected: Day; onPick: (d: Day) => void }) {
  const snap = useSnapshot();
  const today = snap.today;
  const [month, setMonth] = useState<MonthKey>(() => monthOf(selected));
  const lead = weekday(monthDays(month)[0]);

  return (
    <div className="picker">
      <div className="picker-head">
        <span className="month">{MONTH_LONG[month.month - 1]} {month.year}</span>
        <button type="button" className="quiet-btn" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}>
          <IconChevronLeft size={11} strokeWidth={2} />
        </button>
        <button type="button" className="link-btn" onClick={() => onPick(today)}>Today</button>
        <button type="button" className="quiet-btn" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}>
          <IconChevronRight size={11} strokeWidth={2} />
        </button>
      </div>
      <div className="picker-grid">
        {WEEKDAY_LETTER.map((l, i) => (
          <div key={`l${i}`} className="picker-letter" aria-hidden="true">{l}</div>
        ))}
        {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
        {monthDays(month).map((d) => {
          const future = d > today;
          const bin = future ? 0 : scoreBin(scoreOn(snap.data, d));
          const planned = future && (snap.data.days[d]?.tasks.length ?? 0) > 0;
          const p = parts(d);
          const cls = [
            "picker-day",
            bin > 0 ? `heat-${bin}` : "",
            d === today ? "today" : "",
            d === selected ? "selected" : d === today ? "is-today" : "",
          ].join(" ");
          return (
            <button
              type="button"
              key={d}
              className={cls}
              aria-label={`${WEEKDAY_LONG[weekday(d)]} ${p.day} ${MONTH_LONG[p.month - 1]}${d === today ? ", today" : ""}`}
              onClick={() => onPick(d)}
            >
              {p.day}
              {planned && <span className="dot" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
