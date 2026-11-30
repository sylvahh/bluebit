// The calendar: month grade, heatmap month with ISO week numbers, legend, the week report,
// and the selected day's note beside it. Port of BlueBit/Views/CalendarScreen.swift.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Day, MonthKey } from "../core/day";
import {
  addDays, compareMonths, firstDay, isoWeek, mondayOf, monthOf, parts, sameMonth, weekday,
  MONTH_LONG, MONTH_SHORT, WEEKDAY_LETTER, WEEKDAY_LONG, WEEKDAY_SHORT, daysInMonth,
} from "../core/day";
import type { WeekStats } from "../core/logic";
import { formatScore, GRADE_SCALE, monthResult, scoreBin, scoreOn, weekStats } from "../core/logic";
import { useSnapshot, useStore } from "./context";
import { useHoverTip } from "./HoverTip";
import { IconChevronLeft, IconChevronRight } from "./icons";
import { Note } from "./Note";

export function CalendarHeaderActions() {
  const store = useStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft") store.showMonth(-1);
      else if (e.key === "ArrowRight") store.showMonth(1);
      else if (e.key === "t" || e.key === "T") store.showToday();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);
  return (
    <>
      <button type="button" className="toolbar-btn icon" aria-label="Previous month" title="Previous month (Ctrl+Left)" onClick={() => store.showMonth(-1)}>
        <IconChevronLeft />
      </button>
      <button type="button" className="toolbar-btn" title="Today (Ctrl+T)" onClick={() => store.showToday()}>
        Today
      </button>
      <button type="button" className="toolbar-btn icon" aria-label="Next month" title="Next month (Ctrl+Right)" onClick={() => store.showMonth(1)}>
        <IconChevronRight />
      </button>
    </>
  );
}

export function calendarTitle(m: MonthKey): string {
  return `${MONTH_LONG[m.month - 1]} ${m.year}`;
}

export function CalendarScreen() {
  const snap = useSnapshot();
  const month = snap.displayMonth;
  return (
    <div className="calendar-page">
      <div className="calendar-main">
        <GradeHeader month={month} />
        <MonthGrid month={month} />
        <Legend />
        <div className="divider" />
        <WeekReport day={snap.selectedDay} />
      </div>
      <div className="calendar-note card">
        <Note key={snap.selectedDay} day={snap.selectedDay} scope="inspector" />
      </div>
    </div>
  );
}

// MARK: Grade

function GradeHeader({ month }: { month: MonthKey }) {
  const snap = useSnapshot();
  const name = MONTH_LONG[month.month - 1];
  const r = monthResult(snap.data, month, snap.today);
  const [tip, tipLayer] = useHoverTip(GRADE_SCALE);

  if (!r) {
    const current = monthOf(snap.today);
    const cmp = compareMonths(month, current);
    const message = cmp > 0
      ? "This month hasn’t started."
      : cmp === 0
        ? "It starts after your first finished day. Empty days never count against you."
        : `Nothing tracked in ${name}.`;
    return (
      <div className="grade-head">
        <div className="grade-badge grade-none" aria-hidden="true">–</div>
        <div>
          <div className="grade-title">No grade yet</div>
          <div className="grade-sub">{message}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="grade-head">
      <div className={`grade-badge grade-${r.grade}`} role="img" aria-label={`${name} grade ${r.grade}`} {...tip}>
        {r.grade}
      </div>
      {tipLayer}
      <div>
        <div className="grade-title">{name} {r.isFinal ? "grade" : "so far"}</div>
        <div className="grade-sub">
          {formatScore(r.average)} average over {r.scoredDays} day{r.scoredDays === 1 ? "" : "s"}
          {r.isFinal ? "" : ". Final grade when the month ends."}
        </div>
      </div>
    </div>
  );
}

// MARK: Month grid

interface Metrics {
  gap: number;
  cellW: number;
  cellH: number;
  font: number;
  headFont: number;
  headHeight: number;
}

/** The Mac app's sizing: cells grow with the window, dates and weekday names scale with them. */
function metrics(width: number): Metrics {
  const gap = 6;
  const cellW = Math.max(30, (width - gap * 7) / 7.5);
  const headFont = Math.min(14, Math.max(11.5, cellW * 0.15));
  return {
    gap,
    cellW,
    cellH: Math.max(34, cellW * 0.8),
    font: Math.min(20, Math.max(13, cellW * 0.21)),
    headFont,
    headHeight: headFont + 8,
  };
}

function MonthGrid({ month }: { month: MonthKey }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const m = metrics(width);
  const first = firstDay(month);
  const lead = weekday(first);
  const rows = Math.ceil((lead + daysInMonth(month)) / 7);
  const start = addDays(first, -lead);

  return (
    <div ref={ref} className="month-grid" style={{ gap: m.gap }}>
      <div className="grid-row grid-head" aria-hidden="true" style={{ gap: m.gap, height: m.headHeight - m.gap, fontSize: m.headFont }}>
        {WEEKDAY_SHORT.map((w) => (
          <div key={w} style={{ width: m.cellW }}>{w}</div>
        ))}
        <div style={{ width: m.cellW / 2 }}>Week</div>
      </div>
      {Array.from({ length: rows }, (_, r) => {
        const monday = addDays(start, r * 7);
        return (
          <div className="grid-row" key={monday} style={{ gap: m.gap }}>
            {[0, 1, 2, 3, 4, 5, 6].map((c) => {
              const d = addDays(monday, c);
              return sameMonth(monthOf(d), month) ? (
                <DayCell key={d} day={d} m={m} />
              ) : (
                <div key={d} style={{ width: m.cellW, height: m.cellH }} />
              );
            })}
            <WeekCell monday={monday} m={m} />
          </div>
        );
      })}
    </div>
  );
}

function DayCell({ day, m }: { day: Day; m: Metrics }) {
  const store = useStore();
  const snap = useSnapshot();
  const today = snap.today;
  const future = day > today;
  const s = future ? null : scoreOn(snap.data, day);
  const bin = scoreBin(s);
  const sheet = snap.data.days[day];
  const planned = future && (sheet?.tasks.length ?? 0) > 0;
  const selected = snap.selectedDay === day;
  const p = parts(day);
  const label = `${WEEKDAY_SHORT[weekday(day)]} ${p.day} ${MONTH_SHORT[p.month - 1]} · `
    + (s !== null ? `${formatScore(s)} of 10` : future ? (planned ? "planned" : "nothing planned") : "no tasks")
    + (sheet?.edited ? " · edited" : "");
  const [tip, tipLayer] = useHoverTip(label);

  const cls = [
    "day-cell",
    future ? "future" : `heat-${bin}`,
    day === today ? "today" : "",
    day === today && bin < 4 ? "low" : "",
    selected ? "selected" : "",
  ].join(" ");

  return (
    <>
      <button
        type="button"
        className={cls}
        style={{ width: m.cellW, height: m.cellH, fontSize: m.font }}
        aria-label={label}
        aria-pressed={selected}
        onClick={() => store.select(day)}
        {...tip}
      >
        {p.day}
        {planned && <span className="dot" />}
      </button>
      {tipLayer}
    </>
  );
}

function WeekCell({ monday, m }: { monday: Day; m: Metrics }) {
  const snap = useSnapshot();
  const stats = weekStats(snap.data, monday, snap.today);
  const week = isoWeek(monday);
  const label = `Week ${week} · `
    + (stats.average !== null ? `average ${formatScore(stats.average)} of 10` : monday > snap.today ? "not started" : "no finished days yet");
  const [tip, tipLayer] = useHoverTip(label);
  return (
    <>
      <div
        className="week-cell"
        role="img"
        aria-label={label}
        style={{ width: m.cellW / 2, height: m.cellH, fontSize: m.font * 0.85 }}
        {...tip}
      >
        {week}
      </div>
      {tipLayer}
    </>
  );
}

function Legend() {
  return (
    <div className="legend" aria-hidden="true">
      <span className="less">Less</span>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`sw heat-${i}`} />
      ))}
      <span className="more">More</span>
    </div>
  );
}

// MARK: Week report

function WeekReport({ day }: { day: Day }) {
  const snap = useSnapshot();
  const today = snap.today;
  const monday = mondayOf(day);
  const end = addDays(monday, 6);
  const stats = weekStats(snap.data, monday, today);
  const previous = weekStats(snap.data, addDays(monday, -7), today).average;
  const inWeek = today >= monday && today <= end;
  const pm = parts(monday);
  const pe = parts(end);
  const range = pm.month === pe.month
    ? `${pm.day}–${pe.day} ${MONTH_SHORT[pe.month - 1]}`
    : `${pm.day} ${MONTH_SHORT[pm.month - 1]} – ${pe.day} ${MONTH_SHORT[pe.month - 1]}`;

  return (
    <section className="week-report">
      <h2>Week {isoWeek(monday)} · {range}</h2>
      <div className="week-strip">
        {stats.days.map((d) => {
          const s = d <= today ? scoreOn(snap.data, d) : null;
          const bin = scoreBin(s);
          return (
            <div className="d" key={d} role="img" aria-label={`${WEEKDAY_LONG[weekday(d)]}: ${s !== null ? formatScore(s) : "no score"}`}>
              <span className="letter">{WEEKDAY_LETTER[weekday(d)]}</span>
              <span className={`val heat-${bin}`}>{s !== null ? formatScore(s) : ""}</span>
            </div>
          );
        })}
      </div>
      <div className="week-lines">
        {stats.scoredDays === 0 ? (
          <span>
            {monday > today
              ? "This week hasn’t started yet."
              : inWeek
                ? "Today is still in progress. The week’s average starts once a day ends."
                : "Nothing tracked this week."}
          </span>
        ) : (
          <>
            <Lead stats={stats} previous={previous} />
            {stats.best && stats.scoredDays > 1 && (
              <span>Best day: <b>{WEEKDAY_LONG[weekday(stats.best.day)]}, {formatScore(stats.best.score)}</b>.</span>
            )}
            {stats.routinesTotal > 0 && (
              <span>Routines: <b>{stats.routinesDone} of {stats.routinesTotal}</b> done.</span>
            )}
            <span>Stars earned: <b>{stats.starsDone} of {stats.starsTotal}</b>.</span>
            {stats.mostCarried && (
              <span>
                Carried over most: <b>{stats.mostCarried.title}</b>
                {stats.mostCarried.count > 1 ? ` (${stats.mostCarried.count} times).` : "."}
              </span>
            )}
            {inWeek && <span>Today is still in progress.</span>}
          </>
        )}
      </div>
    </section>
  );
}

function Lead({ stats, previous }: { stats: WeekStats; previous: number | null }) {
  let delta = "";
  if (previous !== null && stats.average !== null) {
    const d = Math.round((stats.average - previous) * 10) / 10;
    delta = d === 0 ? ", the same as last week" : `, ${d > 0 ? "up" : "down"} ${Math.abs(d).toFixed(1)} on last week`;
  }
  const n = stats.scoredDays;
  return (
    <span className="lead">
      <b>{formatScore(stats.average)}</b> average over {n} scored day{n === 1 ? "" : "s"}{delta}.
    </span>
  );
}
