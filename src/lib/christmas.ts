// The Christmas look (Dec 2026): lights, a few snowflakes and a Santa hat. Decoration only, no text.
// Only on the home page, Help's first page and Support: never on safety, legal, account or sign-in pages, or in the journal.
// To turn it off early, set CHRISTMAS to false. Otherwise it ends by itself: pages are drawn per request,
// so no release is needed. The end is when 6 January 2027 is over everywhere (noon UTC on the 7th).
const CHRISTMAS = true;
const ENDS = Date.UTC(2027, 0, 7, 12);

export function isChristmas(now: number = Date.now(), on: boolean = CHRISTMAS): boolean {
  return on && now < ENDS;
}
