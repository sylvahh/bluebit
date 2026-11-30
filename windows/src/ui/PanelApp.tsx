// The taskbar note: today's sheet in a small window that opens from the tray icon.
// Port of PanelView in BlueBit/BlueBitApp.swift.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Day } from "../core/day";
import { useSnapshot, useStore } from "./context";
import { Note } from "./Note";

export function PanelApp() {
  const store = useStore();
  const snap = useSnapshot();
  /** The day the note shows; null means today. Resets to today each time the note is put away. */
  const [pickedDay, setPickedDay] = useState<Day | null>(null);
  const [resetToken, setResetToken] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const lastHeight = useRef(0);
  const day = pickedDay ?? snap.today;

  // Tell the app process the content's height so the window fits it exactly.
  const reportHeight = () => {
    const el = rootRef.current;
    if (!el) return;
    const h = Math.ceil(el.getBoundingClientRect().height);
    if (h > 0 && h !== lastHeight.current) {
      lastHeight.current = h;
      void store.backend.panelResize(h);
    }
  };

  // Measured after every render (also works while the window is hidden, when resize
  // observers may not run), and whenever the content's size changes on its own.
  useLayoutEffect(reportHeight);
  const reportRef = useRef(reportHeight);
  reportRef.current = reportHeight;
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => reportRef.current());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const offs: (() => void)[] = [];
    void store.backend.onPanelShown(() => {
      store.refreshDay();
      addRef.current?.focus();
    }).then((off) => offs.push(off));
    void store.backend.onPanelHidden(() => {
      setPickedDay(null);
      setResetToken((n) => n + 1);
      scrollRef.current?.scrollTo(0, 0); // reopen at the top: today's title first
    }).then((off) => offs.push(off));
    return () => offs.forEach((off) => off());
  }, [store]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        void store.backend.hidePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);

  // The window is as tall as the content, up to the screen's height. Past that, the content
  // scrolls inside the window (with no bar), so the add line is always reachable.
  return (
    <div ref={scrollRef} className="panel-scroll scroll-quiet">
      <div ref={rootRef} className="panel-root">
        <Note
          key={day}
          day={day}
          scope="panel"
          onPickDay={setPickedDay}
          resetToken={resetToken}
          addInputRef={addRef}
        />
        {snap.saveProblem && (
          <div className="banner" role="alert">
            <span>{snap.saveProblem}</span>
            <button type="button" className="toolbar-btn" onClick={() => store.clearSaveProblem()}>OK</button>
          </div>
        )}
      </div>
    </div>
  );
}
