import { useSyncExternalStore } from "react";

// Whether a help card (SafetyCard) is open on the page, whoever opened it: a flagged save or a help button. While one is,
// no question goes over it and no landed save takes it away; only the person closes it (UX, 25 Dec). A question or a
// reload that comes by itself, as a save's answer, waits until then. This is in the tab's memory only and never sent. One
// thing leaves the memory, for one page load: the mark below.
let open = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

// The card itself says so (SafetyCard's effect), and takes it back when it goes.
export function helpCardOpened(): () => void {
  open++;
  if (leaving) leaveMark();
  tell();
  return () => {
    open--;
    tell();
  };
}

export const helpCardShown = () => open > 0;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useHelpCardShown = () => useSyncExternalStore(subscribe, helpCardShown, () => false);

// Something that would take the card away, as a reload: at once with none open, else when it's closed.
export function afterHelpCard(go: () => void): void {
  if (open === 0) return go();
  const wait = () => {
    if (open > 0) return;
    listeners.delete(wait);
    go();
  };
  listeners.add(wait);
}

// The session can end while a card is open. The next answer from the server then sends the page to sign-in, with a full
// page load, and the card went with it. So a card that's open between that answer and the load leaves a mark in this tab:
// a card was open, and nothing more (no time, person, country or reason, and the same whether a save or a help button
// opened it). The next page takes the mark away as its code starts, before a card can show; sign-in alone, and only when
// its address says the session ended, opens the card again over it.
const MARK = "moodbow.help-open";
const SESSION_OVER = /\/sign-in\?signed_out=(?:session|account)$/;
const atSessionOver = () => SESSION_OVER.test(window.location.pathname + window.location.search);
// That answer has come, and the page goes as soon as sign-in answers: a second or two on a slow connection.
let leaving = false;

const leaveMark = () => {
  try {
    window.sessionStorage.setItem(MARK, "1");
  } catch {
    // storage unavailable: sign-in shows its own help button
  }
};
const takeMark = (): boolean => {
  try {
    const marked = window.sessionStorage.getItem(MARK) === "1";
    window.sessionStorage.removeItem(MARK);
    return marked;
  } catch {
    // storage unavailable: nothing was kept
    return false;
  }
};

// Called with whatever a server action threw: only Next's redirect to that page counts. Gives null, so it can be the
// action's whole catch.
export function keepHelpCard(e: unknown): null {
  const digest = (e as { digest?: unknown } | null | undefined)?.digest;
  if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;") && SESSION_OVER.test(digest.split(";")[2] ?? "")) {
    leaving = true;
    if (open > 0) leaveMark();
  }
  return null;
}

// The person closed it (SafetyCard's Close, Escape or its plan link; not the page going away under it): sign-in mustn't
// open what they've closed. Another card still open keeps the mark.
export function helpCardClosed(): void {
  if (open <= 1) takeMark();
}

let asked = false;

// On every page load, whatever the page (LocalDataWipe is on all of them): the mark goes first, so a reload or Back never
// opens the card a second time.
export function takeHelpCardMark(): void {
  leaving = false;
  asked = takeMark() && atSessionOver();
}
if (typeof window !== "undefined") takeHelpCardMark();

// For sign-in's help button: whether to open by itself. Not in the server's page, so it comes once the page is running.
export const useHelpCardAsked = () => useSyncExternalStore(subscribe, () => asked, () => false);
export function helpCardAnswered(): void {
  asked = false;
  tell();
}
// Off to another page without closing it (Back): it was for that page only.
export function helpCardLeft(): void {
  if (!atSessionOver()) helpCardAnswered();
}
