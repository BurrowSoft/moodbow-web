import { afterHelpCard } from "@/lib/safety/helpCardShown";

// The pages that list entries, with or without a language in front: Today, the Timeline and its days, and Insights, whose
// reflections link to theirs. No entry or letter is written on them. A check-in they're filling in stays through a new read;
// only if that read fails can tags and routine ticks that aren't saved yet go (its draft doesn't hold them).
const LISTS_ENTRIES = /^(?:\/[a-z-]{2,5})?\/app(?:\/timeline(?:\/[^/]+)?|\/insights(?:\/reflections)?)?$/i;

// An entry is deleted, and its page may be gone by now. If they're looking at a list of entries, it's read again, so the
// entry leaves it: Next keeps a late answer to itself until the page's next request, so the list wouldn't change by itself.
// On any other page nothing is read again: they may be writing there. With a help card open it waits until that's closed:
// what the card stands on could go with the entry.
export function entryGone(router: { refresh: () => void }): void {
  afterHelpCard(() => {
    if (LISTS_ENTRIES.test(window.location.pathname)) router.refresh();
  });
}
