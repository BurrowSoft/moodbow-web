"use client";

import { useEffect, useRef, useState } from "react";
import { MAIL_BUTTON, MAIL_BUTTON_BOX, MAIL_CARD, MAIL_HEADING, MAIL_NOTE, MAIL_TEXT } from "@/components/mailCard";
import { Link } from "@/i18n/navigation";
import { mailToken, tokenInAddress } from "@/lib/mailToken";
import { giftClaim, giftState, type GiftState } from "@/lib/newsCalls";
import { GiftBox, type Box } from "./GiftBox";

export type GiftStrings = {
  gift: string;
  text: string;
  get: string;
  done: string;
  next: string;
  play: string;
  newYear: string;
  newGift: string;
  come: string;
  over: string;
  error: string;
  contact: string;
};

// The lid's 300 ms and the paw prints' 600 (globals.css): then the words change and Bo comes up.
const OPENING_MS = 900;
// The first look without an answer is tried once more by itself after this long.
const AGAIN_MS = 3000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

type Row = { heading: string; text: string; next?: string; button: "book" | "play" | "contact" };
function rowOf(state: GiftState, s: GiftStrings): Row {
  switch (state) {
    case "open":
      return { heading: s.gift, text: s.text, button: "book" };
    case "done":
      return { heading: s.gift, text: s.done, next: s.next, button: "play" };
    case "newyear":
      return { heading: s.newYear, text: s.newGift, next: s.next, button: "play" };
    case "soon":
      return { heading: s.newYear, text: s.come, button: "play" };
    case "over":
      return { heading: s.over, text: s.come, button: "play" };
    case "unknown":
      return { heading: s.gift, text: s.error, button: "contact" };
  }
}

// "Open my gift" from the New Year e-mail. Opening the page only looks (mail programs open links by themselves); the
// button books, and its answer counts, not the one from opening.
export function GiftView({ strings, playUrl }: { strings: GiftStrings; playUrl: string }) {
  const [state, setState] = useState<GiftState | "loading">("loading");
  const [box, setBox] = useState<Box>("closed");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const token = useRef<string | null>(null);
  const tapped = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let looks = 0;
    const look = async () => {
      const mine = ++looks;
      const link = (token.current = mailToken("gift"));
      let found = link ? await giftState(link) : await Promise.resolve<GiftState>("unknown");
      if (link && found === null && mine === looks) {
        await wait(AGAIN_MS);
        if (mine === looks) found = await giftState(link);
      }
      if (mine !== looks) return;
      // Still no answer: the button stays, with the line under it. What a tap gives is the server's to say.
      setError(found === null);
      setBox(found === "done" ? "open" : "closed");
      setState(found ?? "open");
    };
    // Another gift's link in the same tab changes only what's after the "#": no new page, so look again.
    const again = () => {
      const next = tokenInAddress();
      // "Skip to content" put its own there: the token goes back, for a reload.
      if (!next) mailToken("gift");
      if (!next || next === token.current) return;
      tapped.current = false;
      setError(false);
      setBusy(false);
      setBox("closed");
      setState("loading");
      void look();
    };
    void look();
    window.addEventListener("hashchange", again);
    return () => {
      looks++;
      window.removeEventListener("hashchange", again);
    };
  }, []);

  // The tap's answer: the new words are read out, and the keyboard goes on from the heading.
  useEffect(() => {
    if (tapped.current && state !== "loading" && state !== "open") heading.current?.focus();
  }, [state]);

  async function book() {
    const mine = token.current;
    if (busy || !mine) return;
    setBusy(true);
    setError(false);
    const answer = await giftClaim(mine);
    if (token.current !== mine) return;
    if (answer === null) {
      setError(true);
      setBusy(false);
      return;
    }
    tapped.current = true;
    if (answer === "done") {
      setBox("opening");
      if (!reducedMotion()) await wait(OPENING_MS);
      if (token.current !== mine) return;
    }
    setState(answer);
    setBusy(false);
  }

  const loading = state === "loading";
  const row = rowOf(loading ? "open" : state, strings);
  return (
    <div className={MAIL_CARD} data-testid="gift-card" data-state={state}>
      <GiftBox box={box} bo={busy || state === "done"} />
      <h1 ref={heading} tabIndex={-1} data-testid="gift-heading" className={`mt-[20px] ${MAIL_HEADING}`}>
        {row.heading}
      </h1>
      <div aria-live="polite" className="mt-[10px]">
        <p data-testid="gift-text" className={`${MAIL_TEXT} ${loading ? "invisible" : ""}`}>
          {row.text}
        </p>
        {row.next && (
          <p data-testid="gift-next" className={`mt-[8px] ${MAIL_NOTE}`}>
            {row.next}
          </p>
        )}
      </div>
      <div className="mt-[24px]">
        {loading ? (
          // The button's own words, not to be seen: they wrap as the button's will, so nothing jumps.
          <div aria-hidden="true" data-testid="gift-wait" className={`${MAIL_BUTTON_BOX} bg-border`}>
            <span className="invisible">{strings.get}</span>
          </div>
        ) : row.button === "book" ? (
          // aria-disabled, not disabled: the keyboard stays on it until the answer is there.
          <button type="button" data-testid="gift-book" aria-disabled={busy} onClick={book} className={MAIL_BUTTON}>
            {strings.get}
          </button>
        ) : row.button === "play" ? (
          <a href={playUrl} rel="noreferrer" data-testid="gift-play" className={MAIL_BUTTON}>
            {strings.play}
          </a>
        ) : (
          <Link href="/support" data-testid="gift-contact" className="inline-flex min-h-12 items-center px-[12px] font-medium text-accent underline underline-offset-4">
            {strings.contact}
          </Link>
        )}
        {error && (
          <p role="alert" data-testid="gift-error" className={`mt-[12px] ${MAIL_TEXT}`}>
            {strings.error}
          </p>
        )}
      </div>
    </div>
  );
}
