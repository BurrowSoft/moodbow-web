"use client";

import { useEffect, useState, type CSSProperties, type RefObject } from "react";

// Where a row that must stay on screen has gone while a phone's keyboard is up, and where a bar that stands in for it
// goes. The keyboard shrinks only the visual viewport, and the page can move inside it, so a sticky or a plain fixed
// element can be out of sight: the bar is placed from the visual viewport itself, on every move of either.
// The row below what's visible (reading back): the bar goes at the top, as the header does. The row above it: the bar
// goes at the bottom, as the box and Send come right after the row and would be under it at the top.
export type Away = { edge: "top" | "bottom"; style: CSSProperties };

export function useOutOfSight(row: RefObject<HTMLElement | null>, on: boolean): Away | null {
  const [away, setAway] = useState<Away | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const r = row.current?.getBoundingClientRect();
      if (!r) return setAway(null);
      const top = vv.offsetTop, bottom = top + vv.height;
      // A pixel's rounding isn't out of sight.
      const edge = r.bottom > bottom + 1 ? "top" : r.top < top - 1 ? "bottom" : null;
      // Positioned by its own top edge: translateY(-100%) puts the bar just above the keyboard.
      const next: Away | null = edge && { edge, style: { left: vv.offsetLeft, width: vv.width, top: edge === "top" ? top : bottom, transform: edge === "top" ? undefined : "translateY(-100%)" } };
      // The same place as before: the same object, so a scroll doesn't draw the conversation again.
      setAway((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    soon();
    vv.addEventListener("resize", soon);
    vv.addEventListener("scroll", soon);
    window.addEventListener("scroll", soon, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", soon);
      vv.removeEventListener("scroll", soon);
      window.removeEventListener("scroll", soon);
      setAway(null);
    };
  }, [row, on]);
  return away;
}
