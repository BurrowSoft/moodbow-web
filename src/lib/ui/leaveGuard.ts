import { helpCardShown } from "@/lib/safety/helpCardShown";

// Leaving a screen that holds unsaved work, by a way that isn't a link (the
// keyboard shortcuts; reviewer M1 on #110). The entry editor holds the
// guard while it's open; leaveThen(go) asks it first, and the guard calls
// go() after Discard or Keep draft, or straight away with nothing to keep.
// With no guard, go() runs at once (decision 206: every way out asks).
// Letters holds it only while there are words to lose.
type Guard = (go: () => void) => void;

let guard: Guard | null = null;

// Returns the release, for the effect's cleanup; a later holder isn't
// released by an earlier one's cleanup.
export function holdLeaving(g: Guard): () => void {
  guard = g;
  return () => {
    if (guard === g) guard = null;
  };
}

export function leaveThen(go: () => void) {
  if (guard) guard(go);
  else go();
}

// The links in the page (a tab, Back), for the safety plan and letters: one that would leave the page isn't followed, and
// ask(to) gets its address. Returns the release. The entry editor has its own, which clicks the same link again.
export function holdLinks(ask: (to: string) => void): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target === "_blank" || a.href.startsWith("tel:")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname === location.pathname) return;
    // Help is never held up by a question (the Reviewer's read): the help button opens its card, and the text stays in
    // its box; the page with the help numbers opens as usual, and so does a link in an open help card (My safety plan).
    // Other Help articles ask: the footer's Moodbow Plus is one, on every page.
    if (a.hasAttribute("data-help-entry") || /\/help\/get-help-now\/?$/.test(url.pathname) || helpCardShown()) return;
    e.preventDefault();
    e.stopPropagation();
    ask(url.pathname + url.search);
  };
  // On window, in the capture phase: before the page's own listeners, or its loading bar would start behind the question.
  window.addEventListener("click", onClick, true);
  return () => window.removeEventListener("click", onClick, true);
}
