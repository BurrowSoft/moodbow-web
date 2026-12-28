"use client";

import { useEffect, useRef, useState } from "react";
import { MAIL_BUTTON, MAIL_CARD, MAIL_HEADING, MAIL_NOTE, MAIL_TEXT } from "@/components/mailCard";
import { mailToken, tokenInAddress } from "@/lib/mailToken";
import { newsOff } from "@/lib/newsCalls";

export type NewsOffStrings = { heading: string; note: string; button: string; done: string; error: string };

// "Unsubscribe" from an e-mail. Opening it asks and changes nothing (mail programs open links by themselves); the
// button does, without signing in and as often as you like.
export function NewsOffView({ strings }: { strings: NewsOffStrings }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const token = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // The token is read as soon as the page opens, so the footer's language links, which leave the "#…" out, don't lose
  // it. Another link in the same tab changes only what's after the "#": that one hasn't been answered yet.
  useEffect(() => {
    token.current = mailToken("news");
    const again = () => {
      const next = tokenInAddress();
      // "Skip to content" put its own there: the token goes back, for a reload.
      if (!next) mailToken("news");
      if (!next || next === token.current) return;
      token.current = mailToken("news");
      setDone(false);
      setError(false);
      setBusy(false);
    };
    window.addEventListener("hashchange", again);
    return () => window.removeEventListener("hashchange", again);
  }, []);

  async function stop() {
    if (busy) return;
    setBusy(true);
    setError(false);
    const mine = token.current;
    const answer = mine ? await newsOff(mine) : null;
    if (token.current !== mine) return;
    setBusy(false);
    if (answer !== "off") {
      setError(true);
      return;
    }
    heading.current?.focus();
    setDone(true);
  }

  return (
    <div className={MAIL_CARD} data-testid="news-card" data-state={done ? "done" : "ask"}>
      <h1 ref={heading} tabIndex={-1} data-testid="news-heading" className={MAIL_HEADING}>
        {strings.heading}
      </h1>
      <div aria-live="polite" className="mt-[10px]">
        {done && (
          <p data-testid="news-text" className={`mb-[8px] ${MAIL_TEXT}`}>
            {strings.done}
          </p>
        )}
        <p data-testid="news-note" className={done ? MAIL_NOTE : MAIL_TEXT}>
          {strings.note}
        </p>
      </div>
      {!done && (
        <button type="button" data-testid="news-off" aria-disabled={busy} onClick={stop} className={`mt-[24px] ${MAIL_BUTTON}`}>
          {strings.button}
        </button>
      )}
      {error && (
        <p role="alert" data-testid="news-error" className={`mt-[12px] ${MAIL_TEXT}`}>
          {strings.error}
        </p>
      )}
    </div>
  );
}
