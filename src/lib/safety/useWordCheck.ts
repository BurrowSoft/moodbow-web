import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { CrisisKeywords } from "./crisis";
import { CRISIS_KEYWORDS } from "./keywords";
import type { Typos } from "./typoRule";
import { fetchTypos } from "./typosFile";

// The word check in the browser. The exact list is in the page, so a direct phrase spelled as the list has it opens
// the help card at once, offline too. The typo rule's part comes after the page is there; until then, and
// when it can't be read, the check answers from the exact list alone.

// The exact list with the typo rule, once its part is here.
let whole: CrisisKeywords | null = null;
let asking = false;
const places = new Set<() => void>();

const known = () => whole ?? CRISIS_KEYWORDS;
const beforeThePage = () => CRISIS_KEYWORDS;

// Asked when a place with the check opens, and again at every check while it isn't here. Never
// because of what a check answered: the request says nothing about anyone's words. A failure is
// silent. A part of another version (an old file in a cache, or an old page after a deploy) isn't used.
function ask() {
  if (whole || asking) return;
  asking = true;
  fetchTypos()
    .then((part) => {
      const { version, typos } = part as { version: number; typos: Typos };
      if (!CRISIS_KEYWORDS || version !== CRISIS_KEYWORDS.version) return;
      whole = { ...CRISIS_KEYWORDS, typos };
      for (const tell of [...places]) tell();
    })
    .catch(() => {})
    .finally(() => {
      asking = false;
    });
}

function subscribe(tell: () => void) {
  places.add(tell);
  return () => {
    places.delete(tell);
  };
}

// keywords: for a check while drawing; the first drawing is the server's, from the exact list.
// check: for a check at a tap. A "no" from the exact list alone is asked again, by itself, when the
// typo rule's part arrives and the place is still open; a match then calls `late`. It only ever adds
// a card, it never takes one away. The texts that wait for this are only in memory, never in a storage,
// a log or a report, and they're dropped when the place closes.
export function useWordCheck() {
  const keywords = useSyncExternalStore(subscribe, known, beforeThePage);
  const unsure = useRef<{ flags: (keywords: CrisisKeywords | null) => boolean; late: () => void }[]>([]);
  useEffect(() => {
    const again = () => {
      for (const one of unsure.current.splice(0)) if (one.flags(known())) one.late();
    };
    const leave = subscribe(again);
    ask();
    return () => {
      leave();
      unsure.current = [];
    };
  }, []);
  const check = useCallback((flags: (keywords: CrisisKeywords | null) => boolean, late?: () => void): boolean => {
    ask();
    if (flags(known())) return true;
    if (!whole && late) unsure.current.push({ flags, late });
    return false;
  }, []);
  return { keywords, check };
}
