// A small label shown above an element on hover, without the system tooltip delay.
// It is drawn at the top of the page (a portal with fixed position), so cards and scroll areas
// can never hide or clip it. It stays inside the window: it shifts sideways near an edge and
// drops below the element when there's no room above.

import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

const GAP_ABOVE = 32; // matches the Mac app: label top sits 32 pt above the element's top
const EDGE = 8;

interface TipHandlers {
  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => void;
  onMouseLeave: () => void;
}

export function useHoverTip(text: string): [TipHandlers, ReactNode] {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    // A fixed label would drift if the page scrolls under it.
    const hide = () => setAnchor(null);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, [anchor]);

  const handlers: TipHandlers = {
    onMouseEnter: (e) => setAnchor(e.currentTarget.getBoundingClientRect()),
    onMouseLeave: () => setAnchor(null),
  };
  return [handlers, anchor ? createPortal(<TipLabel text={text} anchor={anchor} />, document.body) : null];
}

function TipLabel({ text, anchor }: { text: string; anchor: DOMRect }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const maxLeft = Math.max(EDGE, window.innerWidth - w - EDGE);
    const left = Math.min(maxLeft, Math.max(EDGE, anchor.left + anchor.width / 2 - w / 2));
    let top = anchor.top - GAP_ABOVE;
    if (top < EDGE) top = Math.min(anchor.bottom + 6, window.innerHeight - h - EDGE);
    setPos({ left, top });
  }, [anchor, text]);

  return (
    <div
      ref={ref}
      className="tip"
      aria-hidden="true"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
    >
      {text}
    </div>
  );
}
