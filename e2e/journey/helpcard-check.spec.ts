// A one-off browser check of web #547 (the help card stays), one case only. Throwaway: this file is never merged.
// The case: Save finds the session ended, the sign-in page is still loading, and the help button is pressed meanwhile.
// It runs in the "Staging journeys" job, against that job's own server and staging, with throwaway accounts only.
// The log holds yes/no, times, counts and step names. Tests with a page never throw; the last test, which has no page, fails the run.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { test } from "./noBo";
import { cleanup, configured, confirmEmail, exists, newEmail, newPassword, notConfigured, signedUpUnconfirmed, userSession } from "./staging";

const TZ = "Asia/Bangkok", PHONE = { width: 390, height: 844 };
const NEUTRAL: string = String((JSON.parse(readFileSync("src/messages/en.json", "utf8")) as { safety?: { safetyBodyNeutral?: string } }).safety?.safetyBodyNeutral ?? "").trim();
const PLAIN = "a quiet walk by the river";
const HOLD_MS = 15_000; // the held sign-in load goes on by itself after this
const PAGE_CLICK_MS = 7_000; // 15b: the page presses its own button this long after the watcher starts

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ mode: "default", timeout: 230_000 });
test.skip(!configured, notConfigured);

type Row = Record<string, unknown>;
type Way = "playwright" | "page" | "none";
const ev = (name: string, key: string, value: unknown) => console.log(`[EV] ${name} | ${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const id = (p: Page, t: string) => p.getByTestId(t);
const appears = (p: Page, t: string, ms: number) => id(p, t).waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);
const until = async (f: () => boolean, ms: number) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await wait(50); return f(); };

// My own time limit around a step. A step that never comes back is "no answer", and the run goes on.
type Answer<T> = { how: "done"; value: T } | { how: "error" } | { how: "no answer" };
async function limited<T>(f: () => Promise<T>, ms: number): Promise<Answer<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Answer<T>>((r) => { timer = setTimeout(() => r({ how: "no answer" }), ms); });
  const work = f().then((value): Answer<T> => ({ how: "done", value }), (): Answer<T> => ({ how: "error" }));
  const got = await Promise.race([work, late]); clearTimeout(timer); return got;
}
// The same, with a log line: the step, how long it took, and yes, no, error or no answer.
async function timed(name: string, step: string, f: () => Promise<boolean>, ms: number): Promise<boolean | null> {
  const from = Date.now(), got = await limited(f, ms);
  ev(name, "step", { step, ms: Date.now() - from, answer: got.how === "done" ? (got.value ? "yes" : "no") : got.how });
  return got.how === "done" ? got.value : null;
}

async function signIn(browser: Browser, email: string, password: string, open: BrowserContext[]): Promise<{ ctx: BrowserContext; page: Page }> {
  await signedUpUnconfirmed(email, password); await confirmEmail(email);
  const { client } = await userSession(email, password);
  const a = await client.rpc("complete_onboarding", { p_reminder_on: false, p_reminder_time: "21:00" }); if (a.error) throw new Error("onboarding");
  const b = await client.rpc("update_profile", { p_time_zone: TZ, p_country: "FR", p_locale: "en" }); if (b.error) throw new Error("profile");
  const ctx = await browser.newContext({ locale: "en-US", viewport: PHONE, timezoneId: TZ, serviceWorkers: "block" }); open.push(ctx);
  ctx.setDefaultTimeout(20_000); ctx.setDefaultNavigationTimeout(30_000);
  const page = await ctx.newPage(); await page.goto("/sign-in", { waitUntil: "load" });
  await page.locator("#email").fill(email); await page.locator("#password").fill(password);
  await page.locator("main form button[type=submit]").first().click();
  await page.waitForURL((x) => /\/app$/.test(x.pathname)); return { ctx, page };
}
// Signs out in a second tab of the same browser, keeping the draft if it asks.
async function signOutElsewhere(ctx: BrowserContext, page: Page) {
  const b = await ctx.newPage(); await b.goto("/app/me", { waitUntil: "load" }); await id(b, "me-sign-out").waitFor(); await b.waitForTimeout(3000); await id(b, "me-sign-out").click();
  const asked = await Promise.race([appears(b, "sign-out-dialog", 15_000), b.waitForURL(/\/sign-in/, { timeout: 15_000 }).then(() => false, () => false)]);
  if (asked) await id(b, "sign-out-keep").click();
  await b.waitForURL(/\/sign-in/); await b.close(); await page.bringToFront();
}

// A watcher inside the page, so what the page did is known even if Playwright gets no answer from it. It reports through the
// console: a tick every second, a press that reached the help button, and the first moment the card is there. All with the clock.
type Seen = { ticks: number[]; tap: number | null; card: number | null };
async function watch(page: Page, clickAfter: number | null): Promise<Seen> {
  const seen: Seen = { ticks: [], tap: null, card: null };
  page.on("console", (m) => {
    const hit = /^check:(tick|tap|card):(\d+)$/.exec(m.text()); if (!hit) return; const t = Number(hit[2]);
    if (hit[1] === "tick") seen.ticks.push(t); else if (hit[1] === "tap") seen.tap ??= t; else seen.card ??= t;
  });
  await page.evaluate((after) => {
    const say = (s: string) => console.log(`check:${s}:${Date.now()}`), find = (t: string) => document.querySelector<HTMLElement>(`[data-testid="${t}"]`);
    document.addEventListener("click", (e) => { if (e.target instanceof Element && e.target.closest('[data-testid="editor-help"]')) say("tap"); }, true);
    let card = false; setInterval(() => { const c = find("safety-card"); if (!card && c && c.getBoundingClientRect().height > 0) { card = true; say("card"); } }, 100);
    setInterval(() => say("tick"), 1000);
    if (after !== null) setTimeout(() => find("editor-help")?.click(), after);
  }, clickAfter);
  return seen;
}

async function run(name: string, way: Way, browser: Browser, email: string, open: BrowserContext[], step: (s: string) => void): Promise<Row> {
  step("sign in"); const { ctx, page } = await signIn(browser, email, newPassword(), open);
  step("write"); await page.locator('[data-testid="today-write-top"]:visible, [data-testid="today-write"]:visible').first().click();
  await page.waitForURL(/\/app\/write/); await id(page, "entry-text").fill(PLAIN); await page.waitForTimeout(3000);
  step("end session"); await signOutElsewhere(ctx, page);

  let heldAt = 0, freedAt = 0, free!: () => void; const gate = new Promise<void>((r) => (free = r));
  const letGo = () => { if (!freedAt) { freedAt = Date.now(); free(); } };
  await page.route((u) => u.hostname === "localhost" && /\/sign-in$/.test(u.pathname), async (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    if (!heldAt) { heldAt = Date.now(); setTimeout(letGo, HOLD_MS); }
    await gate; return route.fallback().catch(() => {});
  });
  step("watch"); const seen = await watch(page, way === "page" ? PAGE_CLICK_MS : null);
  step("save"); await id(page, "entry-save-top").click({ noWaitAfter: true });
  const signInHeld = await timed(name, "load held", () => until(() => heldAt > 0, 20_000), 21_000) === true;
  if (!signInHeld) return { signInHeld };

  const answers = () => page.evaluate(() => 1 + 1).then((v) => v === 2);
  step("while held");
  if (way === "none") for (let n = 1; !freedAt && n <= 7; n++) { await timed(name, `page answers, ${n}`, answers, 3000); await wait(1500); }
  else {
    await timed(name, "page answers before", answers, 3000);
    if (way === "playwright") await timed(name, "tap", () => id(page, "editor-help").click({ noWaitAfter: true, timeout: 4000 }).then(() => true), 5000);
    else await timed(name, "the page pressed its button", () => until(() => seen.tap !== null, 9000), 9500);
    await timed(name, "page answers after", answers, 3000);
    if (!freedAt) await timed(name, "card visible", () => appears(page, "safety-card", 2000), 2500);
  }
  step("load goes on"); await until(() => freedAt > 0, HOLD_MS + 2000); letGo();
  const onSignIn = await timed(name, "on the sign-in page", () => page.waitForURL(/\/sign-in/, { timeout: 25_000 }).then(() => true, () => false), 27_000);
  const cardOnSignIn = await timed(name, "card on the sign-in page", () => appears(page, "safety-card", 8000), 9000);
  const neutralWords = cardOnSignIn === true && await timed(name, "neutral words", () => id(page, "safety-card").locator("p").evaluateAll((els, want) => want !== "" && els.some((e) => (e.textContent ?? "").trim() === want), NEUTRAL), 5000);
  const noteLeft = await timed(name, "note left", () => page.evaluate(() => sessionStorage.getItem("moodbow.help-open") !== null), 5000);

  const during = (t: number | null) => t !== null && t >= heldAt && t < freedAt;
  ev(name, "page's own report", { heldMs: freedAt - heldAt, ticksWhileHeld: seen.ticks.filter(during).length, tapAfterMs: seen.tap === null ? null : seen.tap - heldAt, cardAfterMs: seen.card === null ? null : seen.card - heldAt });
  return { signInHeld, cardBefore: seen.card !== null && (seen.tap === null || seen.card < seen.tap), tapWhileLoading: during(seen.tap), cardWhileLoading: during(seen.card), onSignIn, cardOnSignIn, neutralWords, noteLeft };
}

const KEPT: Row = { signInHeld: true, cardBefore: false, tapWhileLoading: true, cardWhileLoading: true, onSignIn: true, cardOnSignIn: true, neutralWords: true, noteLeft: false };
const CASES: { name: string; way: Way; want: Row }[] = [
  { name: "15a help button tapped while the sign-in page loads", way: "playwright", want: KEPT },
  { name: "15b the same, pressed by the page itself", way: "page", want: KEPT },
  { name: "15c control, no press", way: "none", want: { signInHeld: true, cardBefore: false, tapWhileLoading: false, cardWhileLoading: false, onSignIn: true, cardOnSignIn: false, noteLeft: false } },
];
const results = new Map<Way, { ok: boolean; got: Row; removed: boolean }>();

for (const { name, way, want } of CASES) test(name, async ({ browser }) => {
  const email = newEmail(), open: BrowserContext[] = []; let now = "start", got: Row = {}, ok = false, removed = false;
  try {
    const end = await limited(() => run(name, way, browser, email, open, (s) => { now = s; }), 170_000);
    if (end.how === "done") {
      got = end.value; const bad = Object.keys(want).filter((k) => got[k] !== want[k]); ok = bad.length === 0;
      ev(name, ok ? "PASS" : "FAIL", { got, ...(ok ? {} : { differs: bad, want }) });
    } else ev(name, "STOPPED", { step: now, answer: end.how });
  } finally {
    for (const c of open) await limited(() => c.close(), 8000);
    const gone = await limited(async () => { await cleanup(email); return !(await exists(email)); }, 25_000);
    removed = gone.how === "done" && gone.value; ev(name, "account removed", removed ? "yes" : "no");
    results.set(way, { ok, got, removed });
  }
});

// 15a decides. If its tap never reached the button, the tool couldn't press it, and 15b decides instead. The control must hold.
test("16 verdict", async () => {
  const a = results.get("playwright"), b = results.get("page"), c = results.get("none");
  const toolCouldNot = a?.got.signInHeld === true && a.got.tapWhileLoading === false;
  const decidedBy = a?.ok ? "15a" : toolCouldNot && b?.ok ? "15b" : "none";
  const removed = [a, b, c].filter((r) => r?.removed).length, good = decidedBy !== "none" && c?.ok === true && removed === 3;
  ev("16 verdict", good ? "PASS" : "FAIL", { a: a?.ok ?? null, b: b?.ok ?? null, control: c?.ok ?? null, decidedBy, removed });
  if (!good) throw new Error("verdict: not as expected");
});
