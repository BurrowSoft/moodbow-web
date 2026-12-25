// A one-off browser check of web #547 (the help card stays). Throwaway: this file is never merged.
// It runs in the "Staging journeys" job, against that job's own server and staging, with throwaway accounts only.
// The log holds yes/no, counts and step names. The flagged text is read from the contract file and never printed. Tests with a
// page never throw, so Playwright writes no page snapshot; the last test, which has no page, fails the run.
import { test as base, type Browser, type BrowserContext, type Page, type Request } from "@playwright/test";
import { readFileSync } from "node:fs";
import { cleanup, configured, confirmEmail, exists, grantPlusTrial, newEmail, newPassword, notConfigured, seedCheckIns, signedUpUnconfirmed, userSession } from "./staging";

const TZ = "Asia/Bangkok", PHONE = { width: 390, height: 844 };
const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const FLAGGED: string = json("content/contracts/crisis-keywords.json").languages.en.phrases[0];
const NEUTRAL: string = String(json("src/messages/en.json").safety?.safetyBodyNeutral ?? "").trim();
const PLAIN = "a quiet walk by the river";
const day = (back: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() - back * 86_400_000));

const test = base;
test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ mode: "default", timeout: 230_000 });
test.skip(!configured, notConfigured);

type Row = Record<string, unknown>;
type User = { email: string; password: string; client: Awaited<ReturnType<typeof userSession>>["client"] };
const results: boolean[] = [];
const made: string[] = [];
const open: BrowserContext[] = [];
const ev = (name: string, key: string, value: unknown) => console.log(`[EV] ${name} | ${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);

const local = (u: URL) => u.hostname === "localhost";
const id = (p: Page, t: string) => p.getByTestId(t);
const seen = (p: Page, t: string) => p.locator(`[data-testid="${t}"]:visible`).first();
const shows = (p: Page, t: string) => id(p, t).isVisible().catch(() => false);
const appears = (p: Page, t: string, ms: number) => id(p, t).waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);
const gone = (p: Page, t: string, ms = 5000) => id(p, t).waitFor({ state: "detached", timeout: ms }).then(() => true, () => false);
// Would a finger on its middle reach it? inert elements are skipped by elementFromPoint, as they are for a tap.
const tappable = (p: Page, t: string) => p.evaluate((tid) => {
  const el = document.querySelector<HTMLElement>(`[data-testid="${tid}"]`); if (!el) return false;
  el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect();
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return !el.closest("[inert]") && !!hit && (hit === el || el.contains(hit));
}, t);
const until = async (f: () => boolean, ms: number) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); return f(); };
const at = (p: Page) => new URL(p.url()).pathname;
// Is this text anywhere in the browser's own storage? Yes or no only.
const inBrowser = (p: Page, text: string) => p.evaluate((t) => [localStorage, sessionStorage].some((s) => Object.keys(s).some((k) => (s.getItem(k) ?? "").includes(t))), JSON.stringify(text).slice(1, -1));
const hydrated = (p: Page) => p.waitForFunction(() => { const el = document.querySelector("body *"); return !!el && Object.keys(el).some((k) => k.startsWith("__react")); }, null, { timeout: 15_000 }).then(() => {}, () => {});

async function user(plus = false): Promise<User> {
  const email = newEmail(), password = newPassword(); made.push(email);
  await signedUpUnconfirmed(email, password); await confirmEmail(email);
  const { client } = await userSession(email, password);
  const a = await client.rpc("complete_onboarding", { p_reminder_on: false, p_reminder_time: "21:00" }); if (a.error) throw new Error("onboarding");
  const b = await client.rpc("update_profile", { p_time_zone: TZ, p_country: "FR", p_locale: "en" }); if (b.error) throw new Error("profile");
  if (plus) await grantPlusTrial(email);
  return { email, password, client };
}
async function device(browser: Browser, u: User): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ locale: "en-US", viewport: PHONE, timezoneId: TZ, serviceWorkers: "block" }); open.push(ctx);
  const page = await ctx.newPage(); await page.goto("/sign-in", { waitUntil: "load" });
  await page.locator("#email").fill(u.email); await page.locator("#password").fill(u.password);
  await page.locator("main form button[type=submit]").first().click();
  await page.waitForURL((x) => /\/app$/.test(x.pathname), { timeout: 60_000 });
  return { ctx, page };
}
const isAction = (q: Request) => q.method() === "POST" && !!q.headers()["next-action"];
// Holds every server action this page sends from now on, until let go.
async function hold(page: Page) {
  let release!: () => void; const gate = new Promise<void>((r) => (release = r)); const h = { hits: 0, release: () => release() };
  await page.route(local, async (route) => {
    if (!isAction(route.request())) return route.fallback();
    h.hits++; await gate; return route.fallback().catch(() => {});
  });
  return h;
}
// The nth server action from now on reaches the server, and its answer is lost on the way back.
async function loseAnswer(page: Page, nth: number) {
  const h = { hits: 0, reached: false };
  await page.route(local, async (route) => {
    if (!isAction(route.request()) || ++h.hits !== nth) return route.fallback();
    h.reached = await route.fetch({ maxRedirects: 0 }).then((r) => r.status() === 200, () => false);
    return route.abort("failed").catch(() => {});
  });
  return h;
}
async function goto(page: Page, to: string, ready: string) { await page.goto(to, { waitUntil: "load" }); await id(page, ready).waitFor({ state: "attached" }); await hydrated(page); await page.waitForTimeout(1000); }
async function write(page: Page) {
  await page.locator('[data-testid="today-write-top"]:visible, [data-testid="today-write"]:visible').first().click();
  await page.waitForURL(/\/app\/write/); await id(page, "entry-text").waitFor();
}
// Signs out in a second tab of the same browser, keeping any draft if it asks.
async function signOutElsewhere(ctx: BrowserContext, page: Page) {
  const b = await ctx.newPage(); await goto(b, "/app/me", "me-sign-out"); await id(b, "me-sign-out").click();
  const asked = await Promise.race([appears(b, "sign-out-dialog", 15_000), b.waitForURL(/\/sign-in/, { timeout: 15_000 }).then(() => false, () => false)]);
  if (asked) await id(b, "sign-out-keep").click();
  await b.waitForURL(/\/sign-in/, { timeout: 20_000 }); await b.close(); await page.bringToFront(); return asked;
}
// Marks this document. A full page load loses the mark; a change of page inside the site keeps it.
const mark = (page: Page) => page.evaluate(() => { document.documentElement.dataset.check = "1"; });
const neutral = (page: Page) => id(page, "safety-card").locator("p").evaluateAll((els, want) => want !== "" && els.some((e) => (e.textContent ?? "").trim() === want), NEUTRAL);
// #547's note that a card was open. It must be gone once a page has loaded.
const helpNote = (page: Page) => page.evaluate(() => sessionStorage.getItem("moodbow.help-open") !== null);
async function reload(page: Page) { await page.reload({ waitUntil: "load" }); await hydrated(page); await page.waitForTimeout(2000); }
async function afterEnd(page: Page) {
  const onSignIn = await page.waitForURL(/\/sign-in/, { timeout: 25_000 }).then(() => true, () => false); await page.waitForTimeout(2500);
  const notice = await shows(page, "signed-out-notice"), cardStays = await shows(page, "safety-card"), fullLoad = await page.evaluate(() => document.documentElement.dataset.check !== "1");
  if (!cardStays) return { onSignIn, notice, cardStays, fullLoad };
  const noteLeft = await helpNote(page), neutralWords = await neutral(page), closeTappable = await tappable(page, "safety-close");
  await id(page, "safety-close").click(); const closes = await gone(page, "safety-card"); await page.waitForTimeout(1500);
  const noticeAfterClose = await shows(page, "signed-out-notice"), cardAgain = await shows(page, "safety-card"); await reload(page);
  return { onSignIn, notice, cardStays, fullLoad, noteLeft, neutralWords, closeTappable, closes, noticeAfterClose, cardAgain, cardAfterReload: await shows(page, "safety-card") };
}
const entries = async (u: User) => { const r = await u.client.from("entries").select("id", { count: "exact", head: true }); return r.error ? -1 : (r.count ?? -1); };
const entriesReach = async (u: User, n: number, ms: number) => { const end = Date.now() + ms; let got = await entries(u); while (got !== n && Date.now() < end) { await new Promise((r) => setTimeout(r, 1000)); got = await entries(u); } return got; };
// A made-up number in place of the real one, so nothing can call a real line.
const FAKE = "tel:+15550100";

// Runs one case. Only the step's name and the error's class are logged: an error's message can quote the page.
function row(name: string, want: Row, run: (browser: Browser, step: (s: string) => void) => Promise<Row>) {
  test(name, async ({ browser }) => {
    let now = "start", got: Row = {}, ok = false;
    try {
      got = await run(browser, (s) => { now = s; });
      const bad = Object.keys(want).filter((k) => got[k] !== want[k]); ok = bad.length === 0;
      ev(name, ok ? "PASS" : "FAIL", { got, ...(ok ? {} : { differs: bad, want }) });
    } catch (e) { ev(name, "STOPPED", { step: now, error: (e as Error)?.name ?? "Error" }); }
    finally { for (const c of open.splice(0)) await c.close().catch(() => {}); }
    results.push(ok);
  });
}

const KEPT = { cardWhileHeld: true, cardStays: true, closeTappable: true, closes: true, noteLeft: false, neutralWords: true, cardAgain: false, cardAfterReload: false };
const KEPT_SAVE = { ...KEPT, requestHeld: true, onSignIn: true, noticeAfterClose: true };

for (const how of ["signed out in another tab", "cookies cleared"] as const) row(`1 entry, ${how}`, { ...KEPT_SAVE, textInBrowser: true }, async (browser, step) => {
  step("sign in"); const { ctx, page } = await device(browser, await user());
  step("write"); await write(page); await id(page, "entry-text").fill(FLAGGED); await page.waitForTimeout(3000);
  step("end session"); let askedAboutDraft: boolean | null = null;
  if (how === "cookies cleared") await ctx.clearCookies({ name: /^sb-/ }); else askedAboutDraft = await signOutElsewhere(ctx, page);
  await mark(page); const h = await hold(page);
  step("save"); await id(page, "entry-save-top").click(); const cardWhileHeld = await appears(page, "safety-card", 6000); const requestHeld = await until(() => h.hits > 0, 5000);
  step("answer"); h.release(); const end = await afterEnd(page);
  return { askedAboutDraft, requestHeld, cardWhileHeld, ...end, textInBrowser: await inBrowser(page, FLAGGED) };
});

row("2 check-in, signed out in another tab", { tagAdded: true, ...KEPT_SAVE }, async (browser, step) => {
  step("sign in"); const u = await user(); await seedCheckIns(u.email, u.password, day(0), [{ offset: 0, mood: 3 }]);
  const { ctx, page } = await device(browser, u);
  step("fill"); await id(page, "checkin-edit").click(); await id(page, "checkin-tags-input").fill(FLAGGED); await id(page, "checkin-tags-input").press("Enter");
  const tagAdded = (await id(page, "checkin-tags-list").locator("li").count()) === 1;
  step("end session"); await signOutElsewhere(ctx, page); await mark(page); const h = await hold(page);
  step("save"); await id(page, "checkin-save").click(); const cardWhileHeld = await appears(page, "safety-card", 6000); const requestHeld = await until(() => h.hits > 0, 5000);
  step("answer"); h.release(); const end = await afterEnd(page);
  return { tagAdded, requestHeld, cardWhileHeld, ...end, textInBrowser: await inBrowser(page, FLAGGED) };
});

// textInBrowser is only recorded here: a letter keeps no draft yet, and that isn't part of #547.
row("3 letter, signed out in another tab", KEPT_SAVE, async (browser, step) => {
  step("sign in"); const { ctx, page } = await device(browser, await user(true));
  step("letter"); await goto(page, "/app/me/letters", "letter-text"); await id(page, "letter-text").fill(FLAGGED); await page.waitForTimeout(3000);
  step("end session"); await signOutElsewhere(ctx, page); await mark(page); const h = await hold(page);
  step("save"); await id(page, "letter-save").click(); const cardWhileHeld = await appears(page, "safety-card", 6000); const requestHeld = await until(() => h.hits > 0, 5000);
  step("answer"); h.release(); const end = await afterEnd(page);
  return { requestHeld, cardWhileHeld, ...end, textInBrowser: await inBrowser(page, FLAGGED) };
});

// Nothing typed and nothing saved. Only the person closes the card; whether the page behind it changes is recorded, not wanted.
row("4 help button only, signed out in another tab", KEPT, async (browser, step) => {
  step("sign in"); const { ctx, page } = await device(browser, await user());
  step("write"); await write(page); step("end session"); await signOutElsewhere(ctx, page); await mark(page); const h = await hold(page);
  step("tap help"); await id(page, "editor-help").click(); const cardWhileHeld = await appears(page, "safety-card", 6000); const requestHeld = await until(() => h.hits > 0, 5000);
  step("answer"); h.release(); return { requestHeld, cardWhileHeld, ...(await afterEnd(page)) };
});

// Two notes, one of them flagged; no moods, so the import sends two requests: which notes exist, then the notes.
async function importReady(page: Page) {
  await goto(page, "/app/me", "import-file");
  const csv = `date,mood,note\n${day(2)},,"${PLAIN}"\n${day(1)},,"${FLAGGED}"\n`;
  await id(page, "import-file").setInputFiles({ name: "import.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }); await id(page, "import-confirm").waitFor();
}

// written and hits are printed, not judged: the import stopping when Me is left is a separate fault.
row("5 import, page left before it ends", { requestHeld: true, leftMe: true, card: false, lineWhereTheyAre: false, lineBackOnMe: true, helpButton: true, lineAfterReload: false }, async (browser, step) => {
  step("sign in"); const u = await user(); const { page } = await device(browser, u);
  step("choose file"); await importReady(page); const h = await hold(page);
  step("import"); await id(page, "import-confirm").click(); const requestHeld = await until(() => h.hits > 0, 5000);
  step("leave"); await seen(page, "tab-today").click(); await page.waitForURL((x) => /\/app$/.test(x.pathname), { timeout: 20_000 }); const leftMe = /\/app$/.test(at(page));
  step("answer"); h.release(); const written = await entriesReach(u, 2, 30_000); await page.waitForTimeout(3000); const lineWhereTheyAre = (await id(page, "import-crisis").count()) > 0; const card = await shows(page, "safety-card");
  step("back to Me"); await seen(page, "tab-me").click(); await id(page, "import-file").waitFor({ state: "attached" }); await page.waitForTimeout(2000);
  const lineBackOnMe = await shows(page, "import-crisis"), helpButton = await shows(page, "import-get-help");
  step("reload"); await goto(page, "/app/me", "import-file");
  return { requestHeld, leftMe, written, hits: h.hits, card, lineWhereTheyAre, lineBackOnMe, helpButton, lineAfterReload: (await id(page, "import-crisis").count()) > 0 };
});

row("6 import, notes written but the answer is lost", { reached: true, written: 2, failedShown: true, line: true, card: false }, async (browser, step) => {
  step("sign in"); const u = await user(); const { page } = await device(browser, u);
  step("choose file"); await importReady(page); const h = await loseAnswer(page, 2);
  step("import"); await id(page, "import-confirm").click(); const failedShown = await appears(page, "import-failed", 40_000); await page.waitForTimeout(1000);
  return { reached: h.reached, hits: h.hits, written: await entriesReach(u, 2, 10_000), failedShown, line: (await id(page, "import-crisis").count()) > 0, card: await shows(page, "safety-card") };
});

// telAsksWithoutCard is the control: if it is false, this browser never asks for a phone link and askedAtPhone proves nothing.
row("7 phone number on the card while an import runs", { requestHeld: true, card: true, phoneLinks: true, askedAtPhone: false, telAsksWithoutCard: true }, async (browser, step) => {
  step("sign in"); const { page } = await device(browser, await user()); let asked = 0; page.on("dialog", (d) => { if (d.type() === "beforeunload") asked++; void d.dismiss().catch(() => {}); });
  const during = async (f: () => Promise<unknown>) => { const was = asked; await f(); await new Promise((r) => setTimeout(r, 1500)); return asked > was; };
  step("choose file"); await importReady(page); const h = await hold(page); step("import"); await id(page, "import-confirm").click(); const requestHeld = await until(() => h.hits > 0, 5000);
  step("tap help"); await id(page, "me-get-help").click(); const card = await appears(page, "safety-card", 3000);
  step("phone"); const tel = id(page, "safety-card").locator('a[href^="tel:"]'); const phoneLinks = (await tel.count()) > 0; await tel.first().evaluate((a, n) => a.setAttribute("href", n), FAKE);
  const askedAtPhone = await during(() => tel.first().click({ noWaitAfter: true }));
  step("close card"); await id(page, "safety-close").click(); await gone(page, "safety-card");
  step("control"); await page.evaluate((n) => { const a = document.createElement("a"); a.href = n; a.id = "check-tel"; a.textContent = "x"; a.style.cssText = "position:fixed;top:0;left:0;z-index:99;padding:12px"; document.body.append(a); }, FAKE);
  const telAsksWithoutCard = await during(() => page.locator("#check-tel").click({ noWaitAfter: true })); h.release();
  return { requestHeld, card, phoneLinks, askedAtPhone, telAsksWithoutCard };
});

row("8 letter, focus when the save lands", { requestHeld: true, card: true, onLinkBefore: true, landed: true, cardStillOpen: true, sameLinkAfter: true, onTitleAfter: false }, async (browser, step) => {
  step("sign in"); const { page } = await device(browser, await user(true));
  step("letter"); await goto(page, "/app/me/letters", "letter-text"); await id(page, "letter-text").fill(FLAGGED); const h = await hold(page);
  step("save"); await id(page, "letter-save").click(); const card = await appears(page, "safety-card", 6000); const requestHeld = await until(() => h.hits > 0, 5000);
  step("tab"); await page.keyboard.press("Tab"); const onLinkBefore = await page.evaluate(() => { const el = document.activeElement; el?.setAttribute("data-check", "1"); return el?.tagName === "A" && !!el.closest('[data-testid="safety-card"]'); });
  step("answer"); h.release(); const landed = await id(page, "letters-list").waitFor({ state: "attached", timeout: 25_000 }).then(() => true, () => false); await page.waitForTimeout(1500);
  const after = await page.evaluate(() => { const el = document.activeElement; return { sameLinkAfter: el?.getAttribute("data-check") === "1", onTitleAfter: el?.tagName === "H2" && !!el.closest('[data-testid="safety-card"]') }; });
  return { requestHeld, card, onLinkBefore, landed, cardStillOpen: await shows(page, "safety-card"), ...after };
});

row("9 leave question open when a flagged save lands", { requestHeld: true, card: true, question: true, saved: 1, questionAfter: false, stillWriting: true, textThere: true, savedAtEnd: 1 }, async (browser, step) => {
  step("sign in"); const u = await user(); const { page } = await device(browser, u);
  step("write"); await write(page); await id(page, "entry-text").fill(FLAGGED); const h = await hold(page);
  step("save"); await id(page, "entry-save-top").click(); const card = await appears(page, "safety-card", 6000); const requestHeld = await until(() => h.hits > 0, 5000);
  step("close card"); await id(page, "safety-close").click(); await gone(page, "safety-card");
  step("back link"); await seen(page, "nav-back").click(); const question = await appears(page, "entry-leave-dialog", 5000);
  step("answer"); h.release(); const saved = await entriesReach(u, 1, 25_000); await page.waitForTimeout(3000);
  const questionAfter = await shows(page, "entry-leave-dialog"), stillWriting = /\/app\/write/.test(at(page));
  const textThere = await id(page, "entry-text").inputValue({ timeout: 3000 }).then((v) => v === FLAGGED, () => false);
  return { requestHeld, card, question, saved, questionAfter, stillWriting, textThere, savedAtEnd: await entries(u) };
});

// Control: ordinary text. The landing save leaves the page, and the question goes with it, as before #547.
row("10 leave question open when an ordinary save lands", { requestHeld: true, card: false, question: true, saved: 1, left: true, questionAfter: false }, async (browser, step) => {
  step("sign in"); const u = await user(); const { page } = await device(browser, u);
  step("write"); await write(page); await id(page, "entry-text").fill(PLAIN); const h = await hold(page);
  step("save"); await id(page, "entry-save-top").click(); const requestHeld = await until(() => h.hits > 0, 5000); const card = await shows(page, "safety-card");
  step("back link"); await seen(page, "nav-back").click(); const question = await appears(page, "entry-leave-dialog", 5000);
  step("answer"); h.release(); const saved = await entriesReach(u, 1, 25_000); const left = await page.waitForURL((x) => !/\/app\/write/.test(x.pathname), { timeout: 15_000 }).then(() => true, () => false);
  return { requestHeld, card, question, saved, left, questionAfter: await shows(page, "entry-leave-dialog") };
});

row("13 card open on the sign-in page, then a reload", { cardWhileHeld: true, onSignIn: true, cardOnSignIn: true, cardAfterReload: false }, async (browser, step) => {
  step("sign in"); const { ctx, page } = await device(browser, await user());
  step("write"); await write(page); await id(page, "entry-text").fill(FLAGGED); await page.waitForTimeout(3000);
  step("end session"); await signOutElsewhere(ctx, page); const h = await hold(page);
  step("save"); await id(page, "entry-save-top").click(); const cardWhileHeld = await appears(page, "safety-card", 6000);
  step("answer"); h.release(); const onSignIn = await page.waitForURL(/\/sign-in/, { timeout: 25_000 }).then(() => true, () => false); const cardOnSignIn = await appears(page, "safety-card", 8000);
  step("reload"); await reload(page); return { cardWhileHeld, onSignIn, cardOnSignIn, cardAfterReload: await shows(page, "safety-card") };
});

row("14 help card opened and closed, then Sign out", { card: true, closes: true, onSignIn: true, cardOnSignIn: false, noteLeft: false }, async (browser, step) => {
  step("sign in"); const { page } = await device(browser, await user());
  step("help"); await goto(page, "/app/me", "me-sign-out"); await id(page, "me-get-help").click(); const card = await appears(page, "safety-card", 5000); await page.waitForTimeout(1500);
  step("close card"); await id(page, "safety-close").click(); const closes = await gone(page, "safety-card");
  step("sign out"); await id(page, "me-sign-out").click(); const onSignIn = await page.waitForURL(/\/sign-in/, { timeout: 25_000 }).then(() => true, () => false); await page.waitForTimeout(2500);
  return { card, closes, onSignIn, cardOnSignIn: await shows(page, "safety-card"), noteLeft: await helpNote(page) };
});

// Ordinary text, so Save opens no card. The sign-in page's own request is held, and the help button is pressed meanwhile.
row("15 help card opened while the sign-in page is still loading", { cardBefore: false, signInHeld: true, cardWhileLoading: true, onSignIn: true, cardOnSignIn: true, neutralWords: true, noteLeft: false }, async (browser, step) => {
  step("sign in"); const { ctx, page } = await device(browser, await user());
  step("write"); await write(page); await id(page, "entry-text").fill(PLAIN); await page.waitForTimeout(3000);
  step("end session"); await signOutElsewhere(ctx, page);
  let release!: () => void, held = 0; const gate = new Promise<void>((r) => (release = r));
  await page.route((u) => local(u) && /\/sign-in$/.test(u.pathname), async (route) => { if (!route.request().isNavigationRequest()) return route.fallback(); held++; await gate; return route.fallback().catch(() => {}); });
  step("save"); await id(page, "entry-save-top").click({ noWaitAfter: true }); const signInHeld = await until(() => held > 0, 20_000); const cardBefore = await shows(page, "safety-card");
  step("tap help"); await id(page, "editor-help").click({ noWaitAfter: true, timeout: 8000 }); const cardWhileLoading = await appears(page, "safety-card", 5000);
  step("load sign-in"); release(); const onSignIn = await page.waitForURL(/\/sign-in/, { timeout: 25_000 }).then(() => true, () => false); const cardOnSignIn = await appears(page, "safety-card", 8000);
  return { cardBefore, signInHeld, cardWhileLoading, onSignIn, cardOnSignIn, neutralWords: cardOnSignIn && (await neutral(page)), noteLeft: await helpNote(page) };
});

const ROWS = 14;
test("11 accounts removed", async () => {
  test.setTimeout(230_000); let removed = 0, errors = 0;
  for (const email of made) { await cleanup(email).catch(() => { errors++; }); if (!(await exists(email).catch(() => true))) removed++; }
  const ok = made.length === ROWS && removed === ROWS && errors === 0;
  ev("11 accounts removed", ok ? "PASS" : "FAIL", { made: made.length, removed, errors }); results.push(ok);
});
test("12 verdict", async () => {
  const good = results.filter(Boolean).length; ev("12 verdict", "rows", `${good} of ${results.length} as expected`);
  if (results.length !== ROWS + 1 || good !== ROWS + 1) throw new Error(`verdict: ${good} of ${ROWS + 1}`);
});
