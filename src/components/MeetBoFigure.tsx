"use client";

import { useState } from "react";
import { BoFigure } from "./BoFigure";

// WCAG 2.2.2 (Pause, Stop, Hide; UX's ruling, 14 Dec): Bo moves on its own, so a button at its lower right
// pauses it. Paused, every animation stops and Bo rests on Good (the SVG's own attributes). The label flips
// between "Pause Bo" and "Play Bo", with no aria-pressed, so a screen reader hears one thing. The choice lasts
// this visit only. With reduced motion Bo is already still on Good (globals.css), so the button is hidden.
export function MeetBoFigure({ alt, pauseLabel, playLabel, hat }: { alt: string; pauseLabel: string; playLabel: string; hat?: boolean }) {
  const [paused, setPaused] = useState(false);
  return (
    // 120 px below a 360 px page: at 200 % zoom on a phone (a 160 px page) a centred 140 px Bo puts the button,
    // 12 px outside it, 2 px past the edge (smoke.spec.ts, the #497 flip's CI, 14 Dec).
    <div className="relative w-[120px] min-[360px]:w-[140px] sm:w-[160px]">
      <BoFigure alt={alt} hat={hat} className={`h-auto w-full${paused ? " mb-still" : ""}`} />
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={paused ? playLabel : pauseLabel}
        data-testid="meet-bo-toggle"
        className="absolute bottom-0 right-[-12px] inline-flex size-12 items-center justify-center rounded-full border border-border bg-surface text-muted motion-reduce:hidden"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
          {paused ? <path d="M8 5.5v13l10.5-6.5Z" /> : <path d="M7 5h3.5v14H7Zm6.5 0H17v14h-3.5Z" />}
        </svg>
      </button>
    </div>
  );
}
