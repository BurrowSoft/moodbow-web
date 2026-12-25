// A one-off browser check of web #548 (saves still arrive when someone leaves the page). Throwaway: this file is never merged.
// It runs in the "Staging journeys" job, against that job's own server and staging, with throwaway accounts only.
// The second run: only cases 1 and 6, which came out differently from what was wanted in the first.
// A page's actions go out one at a time. Each case holds the page's first action, taps the one under test, so that one waits,
// and then leaves the page. The log holds yes/no, counts, paths without ids and step names, never page text.
// Tests with a page never throw; the last test, which has no page, fails the run.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { test } from "./noBo";
import { cleanup, configured, confirmEmail, exists, newEmail, newPassword, notConfigured, revokeSessions, signedUpUnconfirmed, userSession } from "./staging";

const TZ = "Europe/Paris", DAY = "2026-10-01", PLAIN = "A walk by the river.";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ mode: "default", timeout: 230_000 });
test.skip(!configured, notConfigured);

type Row = Record<string, unknown>;
type Session = Awaited<ReturnType<typeof userSession>>;
const ev = (name: string, key: string, value: unknown) => console.log(`[EV] ${name} | ${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const id = (p: Page, t: string) => p.getByTestId(t);
const until = async (f: () => boolean | Promise<boolean>, ms: number, every = 100) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await wait(every); } return f(); };
const noIds = (path: string) => path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>");

// My own time limit around a step. A step that never comes back is "no answer", and the run goes on.
type Answer<T> = { how: "done"; value: T } | { how: "error" } | { how: "no answer" };
async function limited<T>(f: () => Promise<T>, ms: number): Promise<Answer<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Answer<T>>((r) => { timer = setTimeout(() => r({ how: "no answer" }), ms); });
  const work = f().then((value): Answer<T> => ({ how: "done", value }), (): Answer<T> => ({ how: "error" }));
  const got = await Promise.race([work, late]); clearTimeout(timer); return got;
}

type Setup = { page: Page; session: Session; email: string; password: string };
async function signIn(browser: Browser, email: string, open: BrowserContext[]): Promise<Setup> {
  const password = newPassword();
  await signedUpUnconfirmed(email, password); await confirmEmail(email);
  const session = await userSession(email, password);
  const a = await session.client.rpc("complete_onboarding", { p_reminder_on: false, p_reminder_time: "21:00" }); if (a.error) throw new Error("onboarding");
  const b = await session.client.rpc("update_profile", { p_time_zone: TZ, p_country: "FR", p_locale: "en" }); if (b.error) throw new Error("profile");
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 }, timezoneId: TZ, serviceWorkers: "block" }); open.push(ctx);
  ctx.setDefaultTimeout(20_000); ctx.setDefaultNavigationTimeout(30_000);
  const page = await ctx.newPage(); await page.goto("/sign-in", { waitUntil: "load" });
  await page.locator("#email").fill(email); await page.locator("#password").fill(password);
  await page.locator("main form button[type=submit]").first().click();
  await page.waitForURL((x) => x.pathname === "/app");
  return { page, session, email, password };
}

async function saveEntry(session: Session, moment: boolean): Promise<string> {
  const entry = randomUUID();
  const { error } = await session.client.rpc("save_entry", { p_id: entry, p_date: DAY, p_body: PLAIN, p_is_moment: moment, p_expected_updated_at: null });
  if (error) throw new Error("save_entry"); return entry;
}
async function starOf(session: Session, entry: string): Promise<boolean | null> {
  const { data, error } = await session.client.from("entries").select("is_moment").eq("id", entry).maybeSingle();
  if (error) throw new Error("reading the entry"); return (data as { is_moment: boolean } | null)?.is_moment ?? null;
}
async function countEntries(session: Session): Promise<number> {
  const { count: n, error } = await session.client.from("entries").select("id", { count: "exact", head: true });
  if (error || n === null) throw new Error("counting entries"); return n;
}

// The page's actions, in order. The first waits on its way out until first.letGo(); the ones after it wait for rest.letGo()
// when holdRest is set. sent: the path each one went to. kinds: which action it was, "a" for the first kind seen, "b" for the
// next, and so on; an action's own id is compared here and never logged.
type Gate = { letGo: () => void; open: Promise<void> };
const newGate = (): Gate => { let letGo = () => {}; const open = new Promise<void>((r) => { letGo = r; }); return { letGo, open }; };
async function hold(page: Page, holdRest: boolean) {
  const sent: string[] = [], kinds: string[] = [], seen: string[] = [], first = newGate(), rest = newGate(); if (!holdRest) rest.letGo();
  await page.route((u) => u.hostname === "localhost" && /\/app(\/|$)/.test(u.pathname), async (route) => {
    const r = route.request(), action = r.headers()["next-action"]; if (r.method() !== "POST" || !action) return route.fallback();
    if (!seen.includes(action)) seen.push(action);
    sent.push(noIds(new URL(r.url()).pathname)); kinds.push("abcdefgh"[seen.indexOf(action)] ?? "?");
    await (sent.length === 1 ? first.open : rest.open);
    return route.fallback().catch(() => {});
  });
  return { sent, kinds, first, rest };
}

// Presses a button until the page sends its first action, and says how often it pressed: before the page's code has run, a press
// does nothing, and while that action is out, one more does nothing either.
async function pressFirst(page: Page, testId: string, sent: string[]): Promise<{ firstHeld: boolean; presses: number }> {
  let presses = 0;
  for (; presses < 10 && sent.length === 0;) { await id(page, testId).click(); presses++; await until(() => sent.length > 0, 1500); }
  return { firstHeld: sent.length === 1, presses };
}
const openEntry = (page: Page, entry: string) => page.goto(`/app/entries/${entry}?from=%2Fapp%2Ftimeline`, { waitUntil: "load" });
async function leave(page: Page, tab: "tab-today" | "tab-timeline", path: string) {
  await id(page, tab).first().click({ noWaitAfter: true }); await page.waitForURL((u) => u.pathname === path);
}
// Still on that page 3 s later.
const stays = async (page: Page, path: string) => { await wait(3000); return new URL(page.url()).pathname === path; };
const atSignIn = (page: Page) => new URL(page.url()).pathname === "/sign-in";
async function pressDelete(page: Page) {
  // Pressed until the menu is open: before the page's code has run, a press does nothing.
  const item = id(page, "entry-menu-delete");
  for (let n = 0; n < 10 && !(await item.isVisible()); n++) { await id(page, "entry-more").click(); await until(() => item.isVisible(), 1500); }
  await item.click(); await id(page, "entry-delete-confirm").click();
  await id(page, "entry-delete-dialog").waitFor({ state: "detached" });
}

type Case = { name: string; want: Row; run: (s: Setup, step: (x: string) => void) => Promise<Row> };
const CASES: Case[] = [
  {
    // a = Bring this back, held on the entry. b = the star, sent from the Timeline. c = the Timeline's own request: its month
    // header asks once for that month's check-ins, for its count, and queues behind the star.
    name: "1 star taken off, then the Timeline",
    want: { firstHeld: true, waited: true, sent: ["/app/entries/<id>", "/app/timeline", "/app/timeline"], kinds: ["a", "b", "c"], star: false, stays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, true); const h = await hold(page, false);
      step("open"); await openEntry(page, entry);
      step("hold"); const { firstHeld, presses } = await pressFirst(page, "entry-recall-1", h.sent);
      step("mine"); await id(page, "entry-moment-toggle").click(); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-timeline", "/app/timeline");
      // The held one stays held until the star is saved: it would change the entry's version first.
      step("read"); await until(async () => (await starOf(session, entry)) === false, 30_000, 1000);
      const star = await starOf(session, entry); const stay = await stays(page, "/app/timeline");
      const sent = [...h.sent], kinds = [...h.kinds]; h.first.letGo();
      return { firstHeld, waited, sent, kinds, star, stays: stay, presses };
    },
  },
  {
    // Every session is ended while the Delete waits on Today. It must not go through, and their next tap must tell them: either
    // sign-in itself, or the signed-out screen, whose button leads there (between tabs the shared layout doesn't run again).
    name: "6 Delete waiting, then the session ends",
    want: { firstHeld: true, waited: true, nextFromToday: true, deleteSent: true, entries: 1, told: true, onSignIn: true },
    run: async ({ page, session, email, password }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, true);
      step("open"); await openEntry(page, entry);
      step("hold"); const { firstHeld, presses } = await pressFirst(page, "entry-moment-toggle", h.sent);
      step("mine"); await pressDelete(page); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-today", "/app"); await until(() => h.sent.length === 2, 15_000); const nextFromToday = h.sent[1] === "/app";
      step("end sessions"); await revokeSessions(email, password); h.rest.letGo(); await until(() => h.kinds.includes("b"), 15_000); await wait(5000);
      const deleteSent = h.kinds.includes("b"), before = atSignIn(page);
      step("next tap"); if (!before) await id(page, "tab-timeline").first().click({ noWaitAfter: true });
      const button = id(page, "session-ended-sign-in"); let how = "neither";
      const told = await until(async () => { how = atSignIn(page) ? "sign-in" : (await button.isVisible()) ? "signed-out screen" : "neither"; return how !== "neither"; }, 30_000);
      step("its button"); if (how === "signed-out screen") await button.click({ noWaitAfter: true });
      const onSignIn = told && (await until(() => atSignIn(page), 30_000));
      // Its own token still reads for a while after the session has ended.
      return { firstHeld, waited, nextFromToday, deleteSent, entries: await countEntries(session), told, onSignIn, how, beforeTheTap: before, presses, sent: h.sent, kinds: h.kinds };
    },
  },
];
const results = new Map<string, { ok: boolean; removed: boolean }>();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

for (const { name, want, run } of CASES) test(name, async ({ browser }) => {
  const email = newEmail(), open: BrowserContext[] = []; let now = "sign in", ok = false, removed = false;
  try {
    const end = await limited(async () => run(await signIn(browser, email, open), (s) => { now = s; }), 170_000);
    if (end.how === "done") {
      const got = end.value, bad = Object.keys(want).filter((k) => !same(got[k], want[k])); ok = bad.length === 0;
      ev(name, ok ? "PASS" : "FAIL", { got, ...(ok ? {} : { differs: bad, want }) });
    } else ev(name, "STOPPED", { step: now, answer: end.how });
  } finally {
    for (const c of open) await limited(() => c.close(), 8000);
    const gone = await limited(async () => { await cleanup(email); return !(await exists(email)); }, 30_000);
    removed = gone.how === "done" && gone.value; ev(name, "account removed", removed ? "yes" : "no");
    results.set(name, { ok, removed });
  }
});

test("12 verdict", async () => {
  const all = CASES.map((c) => results.get(c.name)), passed = all.filter((r) => r?.ok).length, removed = all.filter((r) => r?.removed).length;
  const good = passed === CASES.length && removed === CASES.length;
  ev("12 verdict", good ? "PASS" : "FAIL", { cases: CASES.length, passed, removed });
  if (!good) throw new Error("verdict: not as expected");
});
