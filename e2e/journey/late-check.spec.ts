// A one-off browser check of web #548 (saves still arrive when someone leaves the page). Throwaway: this file is never merged.
// It runs in the "Staging journeys" job, against that job's own server and staging, with throwaway accounts only.
// A page's actions go out one at a time. Each case holds the page's first action, taps the one under test, so that one waits,
// and then leaves the page. The log holds yes/no, counts, paths without ids and step names, never page text.
// Tests with a page never throw; the last test, which has no page, fails the run.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "./noBo";
import { addPicture, cleanup, configured, confirmEmail, exists, grantPlusTrial, newEmail, newPassword, notConfigured, pictureFiles, revokeSessions, signedUpUnconfirmed, userSession } from "./staging";

const TZ = "Europe/Paris", DAY = "2026-10-01", PLAIN = "A walk by the river.";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ mode: "default", timeout: 230_000 });
test.skip(!configured, notConfigured);

type Row = Record<string, unknown>;
type Session = Awaited<ReturnType<typeof userSession>>;
type Lang = "en" | "de";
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

type Setup = { ctx: BrowserContext; page: Page; session: Session; email: string; password: string };
async function signIn(browser: Browser, email: string, lang: Lang, plus: boolean, open: BrowserContext[]): Promise<Setup> {
  const password = newPassword();
  await signedUpUnconfirmed(email, password); await confirmEmail(email);
  if (plus) await grantPlusTrial(email);
  const session = await userSession(email, password);
  const a = await session.client.rpc("complete_onboarding", { p_reminder_on: false, p_reminder_time: "21:00" }); if (a.error) throw new Error("onboarding");
  const b = await session.client.rpc("update_profile", { p_time_zone: TZ, p_country: "FR", p_locale: lang }); if (b.error) throw new Error("profile");
  const ctx = await browser.newContext({ locale: lang === "de" ? "de-DE" : "en-US", viewport: { width: 1280, height: 900 }, timezoneId: TZ, serviceWorkers: "block" }); open.push(ctx);
  ctx.setDefaultTimeout(20_000); ctx.setDefaultNavigationTimeout(30_000);
  const page = await ctx.newPage(); await page.goto(`${lang === "de" ? "/de" : ""}/sign-in`, { waitUntil: "load" });
  await page.locator("#email").fill(email); await page.locator("#password").fill(password);
  await page.locator("main form button[type=submit]").first().click();
  await page.waitForURL((x) => x.pathname === (lang === "de" ? "/de/app" : "/app"));
  return { ctx, page, session, email, password };
}

async function saveEntry(session: Session, moment: boolean): Promise<string> {
  const entry = randomUUID();
  const { error } = await session.client.rpc("save_entry", { p_id: entry, p_date: DAY, p_body: PLAIN, p_is_moment: moment, p_expected_updated_at: null });
  if (error) throw new Error("save_entry"); return entry;
}
async function entryRow(session: Session, entry: string): Promise<{ is_moment: boolean; recall_months: number[] | null } | null> {
  const { data, error } = await session.client.from("entries").select("is_moment, recall_months").eq("id", entry).maybeSingle();
  if (error) throw new Error("reading the entry"); return data as { is_moment: boolean; recall_months: number[] | null } | null;
}
async function count(session: Session, table: "entries" | "entry_pictures" | "letters" | "routine_items"): Promise<number> {
  const { count: n, error } = await session.client.from(table).select("id", { count: "exact", head: true });
  if (error || n === null) throw new Error(`counting ${table}`); return n;
}

// The page's actions, in order. The first waits on its way out until first.letGo(); the ones after it wait for rest.letGo()
// when holdRest is set. sent: the path each one went to.
type Gate = { letGo: () => void; open: Promise<void> };
const newGate = (): Gate => { let letGo = () => {}; const open = new Promise<void>((r) => { letGo = r; }); return { letGo, open }; };
async function hold(page: Page, holdRest: boolean) {
  const sent: string[] = [], first = newGate(), rest = newGate(); if (!holdRest) rest.letGo();
  await page.route((u) => u.hostname === "localhost" && /\/app(\/|$)/.test(u.pathname), async (route) => {
    const r = route.request(); if (r.method() !== "POST" || !r.headers()["next-action"]) return route.fallback();
    sent.push(noIds(new URL(r.url()).pathname));
    await (sent.length === 1 ? first.open : rest.open);
    return route.fallback().catch(() => {});
  });
  return { sent, first, rest };
}

// Presses a button until the page sends its first action: before the page's code has run, a press does nothing, and while that
// action is out, one more does nothing either.
async function pressFirst(page: Page, testId: string, sent: string[]): Promise<boolean> {
  for (let n = 0; n < 10 && sent.length === 0; n++) { await id(page, testId).click(); await until(() => sent.length > 0, 1500); }
  return sent.length === 1;
}
const openEntry = (page: Page, prefix: string, entry: string) => page.goto(`${prefix}/app/entries/${entry}?from=%2Fapp%2Ftimeline`, { waitUntil: "load" });
async function leave(page: Page, tab: "tab-today" | "tab-timeline", path: string) {
  await id(page, tab).first().click({ noWaitAfter: true }); await page.waitForURL((u) => u.pathname === path);
}
// Still on that page 3 s later.
const stays = async (page: Page, path: string) => { await wait(3000); return new URL(page.url()).pathname === path; };
// Counts how often "Entry deleted" comes up in the page's own region for screen readers. The page reports through its console,
// with a fixed word and never the text. The region stays when the page changes.
const SAID: string = String((JSON.parse(readFileSync("src/messages/en.json", "utf8")) as { entry?: { entryDeletedAnnounce?: string } }).entry?.entryDeletedAnnounce ?? "").trim();
async function listen(page: Page): Promise<{ said: number }> {
  const heard = { said: 0 };
  page.on("console", (m) => { if (m.text() === "check:said") heard.said++; });
  await page.evaluate((want) => {
    let now = false;
    const look = () => { const is = want !== "" && document.querySelector('[data-testid="app-announce"]')?.textContent?.trim() === want; if (is && !now) console.log("check:said"); now = is; };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, SAID);
  return heard;
}
// They stayed on the entry: back on the Timeline, with the focus on its title (now, and 3 s later) and the notice said once.
async function afterDelete(page: Page, heard: { said: number }): Promise<Row> {
  const movedBack = await page.waitForURL((u) => u.pathname === "/app/timeline", { timeout: 30_000 }).then(() => true, () => false);
  const onTitle = () => page.evaluate(() => { const h1 = document.querySelector("#main h1"); return h1 !== null && document.activeElement === h1; });
  const titleFocused = await until(onTitle, 10_000); await wait(3000);
  return { movedBack, said: heard.said, titleFocused, titleFocusStays: await onTitle() };
}
async function pressDelete(page: Page) {
  // Pressed until the menu is open: before the page's code has run, a press does nothing.
  const item = id(page, "entry-menu-delete");
  for (let n = 0; n < 10 && !(await item.isVisible()); n++) { await id(page, "entry-more").click(); await until(() => item.isVisible(), 1500); }
  await item.click(); await id(page, "entry-delete-confirm").click();
  await id(page, "entry-delete-dialog").waitFor({ state: "detached" });
}

type Case = { name: string; lang?: Lang; plus?: boolean; want: Row; run: (s: Setup, step: (x: string) => void) => Promise<Row> };
const CASES: Case[] = [
  {
    name: "1 star taken off, then the Timeline",
    want: { firstHeld: true, waited: true, sent: ["/app/entries/<id>", "/app/timeline"], star: false, stays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, true); const h = await hold(page, false);
      step("open"); await openEntry(page, "", entry);
      step("hold"); const firstHeld = await pressFirst(page, "entry-recall-1", h.sent);
      step("mine"); await id(page, "entry-moment-toggle").click(); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-timeline", "/app/timeline");
      // The held one stays held until the star is saved: it would change the entry's version first.
      step("read"); await until(async () => (await entryRow(session, entry))?.is_moment === false, 30_000, 1000);
      const star = (await entryRow(session, entry))?.is_moment; const stay = await stays(page, "/app/timeline"); h.first.letGo();
      return { firstHeld, waited, sent: h.sent, star, stays: stay };
    },
  },
  {
    name: "2 the same in German",
    lang: "de",
    want: { firstHeld: true, waited: true, sent: ["/de/app/entries/<id>", "/de/app"], star: false, stays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, true); const h = await hold(page, false);
      step("open"); await openEntry(page, "/de", entry);
      step("hold"); const firstHeld = await pressFirst(page, "entry-recall-1", h.sent);
      step("mine"); await id(page, "entry-moment-toggle").click(); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-today", "/de/app");
      step("read"); await until(async () => (await entryRow(session, entry))?.is_moment === false, 30_000, 1000);
      const star = (await entryRow(session, entry))?.is_moment; const stay = await stays(page, "/de/app"); h.first.letGo();
      return { firstHeld, waited, sent: h.sent, star, stays: stay };
    },
  },
  {
    name: "3 star on, Bring this back changed, then Today",
    want: { firstHeld: true, waited: true, sent: ["/app/entries/<id>", "/app"], star: true, startedAsShown: true, recallChanged: true, stays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, true);
      step("open"); await openEntry(page, "", entry);
      step("hold"); const firstHeld = await pressFirst(page, "entry-moment-toggle", h.sent);
      step("mine"); const chip = id(page, "entry-recall-6"); const before = (await chip.getAttribute("aria-pressed")) === "true";
      await chip.click(); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-today", "/app"); await until(() => h.sent.length === 2, 15_000);
      // The star first, as they were pressed: the months only count on a starred entry.
      step("star"); h.first.letGo(); await until(async () => (await entryRow(session, entry))?.is_moment === true, 30_000, 1000);
      const started = (await entryRow(session, entry))?.recall_months ?? []; h.rest.letGo();
      const has6 = async () => ((await entryRow(session, entry))?.recall_months ?? []).includes(6);
      step("read"); await until(async () => (await has6()) === !before, 30_000, 1000);
      const row = await entryRow(session, entry);
      return { firstHeld, waited, sent: h.sent, star: row?.is_moment, startedAsShown: started.includes(6) === before, recallChanged: (await has6()) === !before, stays: await stays(page, "/app") };
    },
  },
  {
    name: "4 picture removed, then Today",
    plus: true,
    want: { picturesBefore: 1, filesBefore: 2, firstHeld: true, waited: true, sent: ["/app/entries/<id>", "/app"], picturesLeft: 0, filesLeft: 0, entries: 1, stays: true },
    run: async ({ page, session, email }, step) => {
      const entry = await saveEntry(session, true);
      step("picture"); await addPicture(session, entry, new Uint8Array(readFileSync("src/lib/journal/__fixtures__/chromium-canvas.jpg")));
      const picturesBefore = await count(session, "entry_pictures"), filesBefore = (await pictureFiles(email)).length; const h = await hold(page, false);
      step("open"); await openEntry(page, "", entry);
      step("hold"); const firstHeld = await pressFirst(page, "entry-recall-1", h.sent);
      step("mine"); await id(page, "entry-picture-remove").click(); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-today", "/app");
      step("read"); await until(async () => (await count(session, "entry_pictures")) === 0, 30_000, 1000);
      const picturesLeft = await count(session, "entry_pictures"), filesLeft = (await pictureFiles(email)).length, stay = await stays(page, "/app"); h.first.letGo();
      return { picturesBefore, filesBefore, firstHeld, waited, sent: h.sent, picturesLeft, filesLeft, entries: await count(session, "entries"), stays: stay };
    },
  },
  {
    name: "5 Delete while the star is saving, staying on the entry",
    want: { firstHeld: true, waited: true, sent: ["/app/entries/<id>", "/app/entries/<id>"], entries: 0, movedBack: true, said: 1, titleFocused: true, titleFocusStays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, false);
      step("open"); await openEntry(page, "", entry); const heard = await listen(page);
      step("hold"); const firstHeld = await pressFirst(page, "entry-moment-toggle", h.sent);
      step("mine"); await pressDelete(page); await wait(1000); const waited = h.sent.length === 1;
      step("let go"); h.first.letGo(); const back = await afterDelete(page, heard);
      return { firstHeld, waited, sent: h.sent, entries: await count(session, "entries"), ...back };
    },
  },
  {
    // Every session is ended while the Delete waits on Today. It must not go through, and their next tap takes them to sign-in.
    name: "6 Delete waiting, then the session ends",
    want: { firstHeld: true, waited: true, sentFromToday: true, entries: 1, onSignIn: true },
    run: async ({ page, session, email, password }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, true);
      step("open"); await openEntry(page, "", entry);
      step("hold"); const firstHeld = await pressFirst(page, "entry-moment-toggle", h.sent);
      step("mine"); await pressDelete(page); await wait(1000); const waited = h.sent.length === 1;
      step("leave"); await leave(page, "tab-today", "/app"); await until(() => h.sent.length === 2, 15_000); const sentFromToday = h.sent[1] === "/app";
      step("end sessions"); await revokeSessions(email, password); h.rest.letGo(); await wait(5000);
      step("next tap"); if (!/\/sign-in$/.test(new URL(page.url()).pathname)) await id(page, "tab-timeline").first().click({ noWaitAfter: true });
      const onSignIn = await page.waitForURL((u) => /\/sign-in$/.test(u.pathname), { timeout: 30_000 }).then(() => true, () => false);
      // Its own token still reads for a while after the session has ended.
      return { firstHeld, waited, sentFromToday, entries: await count(session, "entries"), onSignIn };
    },
  },
  {
    name: "7 control: letter saved, then Today at once",
    plus: true,
    want: { ready: true, sent: ["/app/me/letters"], saved: 1 },
    run: async ({ page, session }, step) => {
      const h = await hold(page, false); h.first.letGo();
      step("open"); await page.goto("/app/me/letters", { waitUntil: "load" });
      step("write"); const ready = await until(async () => { await id(page, "letter-text").fill(""); await id(page, "letter-text").fill(PLAIN); await id(page, "letter-months-6").check(); return id(page, "letter-save").isEnabled(); }, 15_000, 500);
      step("mine"); await id(page, "letter-save").click({ noWaitAfter: true }); step("leave"); await leave(page, "tab-today", "/app");
      step("read"); await until(async () => (await count(session, "letters")) === 1, 30_000, 1000);
      return { ready, sent: h.sent, saved: await count(session, "letters") };
    },
  },
  {
    name: "8 control: routine item added, then Today at once",
    plus: true,
    want: { ready: true, sent: ["/app/me/routine"], saved: 1 },
    run: async ({ page, session }, step) => {
      const h = await hold(page, false); h.first.letGo();
      step("open"); await page.goto("/app/me/routine", { waitUntil: "load" });
      step("write"); const ready = await until(async () => { await id(page, "routine-new").fill(""); await id(page, "routine-new").fill("Walk"); return id(page, "routine-add").isEnabled(); }, 15_000, 500);
      step("mine"); await id(page, "routine-add").click({ noWaitAfter: true }); step("leave"); await leave(page, "tab-today", "/app");
      step("read"); await until(async () => (await count(session, "routine_items")) === 1, 30_000, 1000);
      return { ready, sent: h.sent, saved: await count(session, "routine_items") };
    },
  },
  {
    // The Code Reviewer's row: nothing else is saving, and they stay until the page moves by itself.
    name: "9 Delete alone, staying on the entry",
    want: { sent: ["/app/entries/<id>"], entries: 0, movedBack: true, said: 1, titleFocused: true, titleFocusStays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, false); h.first.letGo();
      step("open"); await openEntry(page, "", entry); const heard = await listen(page);
      step("mine"); await pressDelete(page); const back = await afterDelete(page, heard);
      return { sent: h.sent, entries: await count(session, "entries"), ...back };
    },
  },
  {
    // The Delete itself is on its way and gets no answer yet: the tab they tap opens at once, and the answer doesn't move them.
    name: "10 a tab tapped while Delete is on its way",
    want: { firstHeld: true, tabOpened: true, sent: ["/app/entries/<id>"], entries: 0, stays: true },
    run: async ({ page, session }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, false);
      step("open"); await openEntry(page, "", entry);
      step("mine"); await pressDelete(page); const firstHeld = await until(() => h.sent.length === 1, 10_000);
      step("tab"); await id(page, "tab-today").first().click({ noWaitAfter: true });
      const tabOpened = await page.waitForURL((u) => u.pathname === "/app", { timeout: 15_000 }).then(() => true, () => false);
      step("let go"); h.first.letGo(); await until(async () => (await count(session, "entries")) === 0, 30_000, 1000);
      return { firstHeld, tabOpened, sent: h.sent, entries: await count(session, "entries"), stays: await stays(page, "/app") };
    },
  },
  {
    // The Code Reviewer's row: Delete from the editor is out, they open the help card, and every session ends. Nothing is tapped
    // after that: the page goes to sign-in by itself, and the card is open there too. Yes/no only, never the card's text.
    name: "11 Delete out, help card open, the session ends, they stay",
    want: { firstHeld: true, cardBefore: true, sent: ["/app/entries/<id>"], entries: 1, onSignIn: true, bySession: true, cardOnSignIn: true },
    run: async ({ page, session, email, password }, step) => {
      const entry = await saveEntry(session, false); const h = await hold(page, false);
      const card = id(page, "safety-card"), shown = () => card.waitFor({ state: "visible", timeout: 15_000 }).then(() => true, () => false);
      step("open"); await openEntry(page, "", entry);
      // Pressed until the editor is open: before the page's code has run, a press does nothing.
      step("edit"); for (let n = 0; n < 10 && !(await id(page, "entry-text").isVisible()); n++) { await id(page, "entry-view-edit").click(); await until(() => id(page, "entry-text").isVisible(), 1500); }
      step("mine"); await id(page, "entry-delete").click(); await id(page, "entry-delete-confirm").click();
      await id(page, "entry-delete-dialog").waitFor({ state: "detached" }); const firstHeld = await until(() => h.sent.length === 1, 10_000);
      step("card"); await id(page, "editor-help").click(); const cardBefore = await shown();
      step("end sessions"); await revokeSessions(email, password); h.first.letGo();
      step("sign-in"); const onSignIn = await page.waitForURL((u) => u.pathname === "/sign-in", { timeout: 30_000 }).then(() => true, () => false);
      const bySession = new URL(page.url()).searchParams.get("signed_out") === "session", cardOnSignIn = onSignIn && (await shown());
      // Its own token still reads for a while after the session has ended.
      return { firstHeld, cardBefore, sent: h.sent, entries: await count(session, "entries"), onSignIn, bySession, cardOnSignIn };
    },
  },
];
const results = new Map<string, { ok: boolean; removed: boolean }>();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

for (const { name, lang = "en", plus = false, want, run } of CASES) test(name, async ({ browser }) => {
  const email = newEmail(), open: BrowserContext[] = []; let now = "sign in", ok = false, removed = false;
  try {
    const end = await limited(async () => run(await signIn(browser, email, lang, plus, open), (s) => { now = s; }), 170_000);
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
