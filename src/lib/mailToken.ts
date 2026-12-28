// The token of an e-mail's link stands after the "#", so no server, log or statistic ever sees it. It stays in the
// address: reloading the page, or coming back from Google Play to a tab the phone has closed, must still find it. (A
// shared week takes its token out of the address: there it's somebody else's week. Here it's the person's own.)
const FORM = /^[A-Za-z0-9_-]{43}$/;

// The footer's language links go to the same page without the "#…", and "Skip to content" puts its own there. So the
// token is kept while the tab stays open, in memory only, and goes back into the address, where a reload needs it.
const kept = new Map<string, string>();

export function tokenInAddress(): string | null {
  const token = window.location.hash.slice(1);
  return FORM.test(token) ? token : null;
}

export function mailToken(page: "gift" | "news"): string | null {
  const token = tokenInAddress();
  if (token) {
    kept.set(page, token);
    return token;
  }
  const known = kept.get(page) ?? null;
  // No "hashchange" comes from this, and what's after the "#" goes to no server.
  if (known) window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#${known}`);
  return known;
}
