// What the public home and welcome pages show on an iPhone, an Android phone and a computer, in en and de, once the App Store
// is off the website, and where the ads link goes. Public pages only: no sign-in, nothing clicked, every request that isn't a
// GET is stopped, no secret is read.
//   node iphone-check.mjs --base http://localhost:3000|https://www.moodbow.com --out <new folder>
// Playwright comes from the folder it is started in. Exit 0 = every row as wanted, 1 = a row differs, 2 = stopped.
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const { chromium, devices } = createRequire(join(process.cwd(), "package.json"))("playwright-core");
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const stop = (why) => { console.log(`STOP ${why}`); process.exit(2); };
const LIVE = "https://www.moodbow.com", LOCAL = "http://localhost:3000", origin = arg("base"), out = arg("out");
if (![LIVE, LOCAL].includes(origin) || !out) stop("--base is this machine's own server or the live site, and --out is needed");
if (existsSync(out)) stop("--out exists already: a new folder per run");
mkdirSync(out, { recursive: true });

const PLAY = "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow";
const DEVICES = {
  iphone: { ...devices["iPhone 13"], defaultBrowserType: undefined },
  android: { ...devices["Pixel 5"], defaultBrowserType: undefined },
  computer: { viewport: { width: 1280, height: 900 } },
};
const LANGS = { en: { prefix: "", locale: "en-US" }, de: { prefix: "/de", locale: "de-DE" } };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let good = 0, bad = 0, pictures = 0;
function row(name, got, wants) {
  const off = Object.keys(wants).filter((k) => got[k] !== wants[k]);
  off.length ? bad++ : good++;
  console.log(`[EV] ${off.length ? "DIFFERENT" : "OK"} ${name} | ${JSON.stringify(got)}${off.length ? ` | wanted ${JSON.stringify(Object.fromEntries(off.map((k) => [k, wants[k]])))}` : ""}`);
}
// Where a link goes, in words: this site's path, "app store", "play", or none.
const goes = (href) => {
  if (!href) return "none";
  const u = new URL(href, origin);
  if (u.hostname === "apps.apple.com") return "app store";
  if (u.href.startsWith(PLAY)) return "play";
  // The local build may name the live site in full: the same page of ours.
  return u.origin === origin || u.origin === LIVE ? u.pathname : u.hostname;
};
const has = (html, s) => html.split(s).length - 1;

// The job's own server may still be starting.
async function ready() {
  for (let n = 0; n < 60; n++) { if (await fetch(`${origin}/`, { redirect: "manual" }).then((r) => r.status === 200, () => false)) return; await pause(1000); }
  stop("the server didn't answer 200 in 60 s");
}
async function load(ctx, path) {
  const page = await ctx.newPage();
  const res = await page.goto(origin + path, { waitUntil: "load", timeout: 45_000 });
  if (!res || res.status() !== 200 || new URL(page.url()).origin !== origin) throw new Error(`${path} answered ${res?.status()}`);
  const sent = await res.text();
  await page.waitForTimeout(2500);
  return { page, sent, now: await page.content() };
}

async function check(browser) {
  const gaps = {};
  for (const device of Object.keys(DEVICES)) for (const [lang, { prefix, locale }] of Object.entries(LANGS)) {
    const ctx = await browser.newContext({ ...DEVICES[device], locale, reducedMotion: "reduce", serviceWorkers: "block" });
    let stopped = 0;
    await ctx.route("**/*", (r) => (r.request().method() === "GET" ? r.continue() : (stopped++, r.abort())));
    const phone = device !== "computer", iphone = device === "iphone";
    for (const where of ["home", "welcome"]) {
      const { page, sent, now } = await load(ctx, where === "home" ? prefix || "/" : `${prefix}/welcome`);
      const seen = await page.evaluate((w) => {
        const el = (t) => document.querySelector(`[data-testid="${t}"]`);
        const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().height > 1;
        const href = (t) => (vis(el(t)) ? el(t).getAttribute("href") : null);
        const badges = [...document.querySelectorAll("img")].filter(vis).map((i) => i.getAttribute("src") || "");
        // The tallest empty stretch in the first block, between things a visitor can see.
        const root = w === "home" ? document.querySelector("h1")?.closest("section") : el("welcome-column");
        const boxes = root ? [...root.querySelectorAll("*")].filter((e) => vis(e) && !e.closest("svg:not(:scope)") && (e.matches("img,svg,button,a") || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))).map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top) : [];
        let end = boxes[0]?.bottom ?? 0, gap = 0; for (const b of boxes) { gap = Math.max(gap, b.top - end); end = Math.max(end, b.bottom); }
        const os = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { return JSON.parse(s.textContent); } catch { return null; } }).flatMap((x) => (x?.["@graph"] ?? [x])).map((x) => x?.operatingSystem).find(Boolean) ?? "none";
        return { appStoreBadge: badges.some((s) => s.includes("app-store-")), playBadge: badges.some((s) => s.includes("google-play-")), boLine: vis(el("home-new-bo2")), boPets: vis(el("home-meet-bo-pets")), start: href("home-start"), tryApp: href("try-app"), gap: boxes.length ? Math.round(gap) : -1, os };
      }, where);
      gaps[`${device} ${lang} ${where}`] = seen.gap;
      const got = { appleLinks: has(sent, "apps.apple.com") + has(now, "apps.apple.com"), bannerTag: has(sent, "apple-itunes-app") + has(now, "apple-itunes-app") > 0, appStoreBadge: seen.appStoreBadge, playBadge: seen.playBadge, gap: seen.gap };
      const wants = { appleLinks: 0, bannerTag: false, appStoreBadge: false, playBadge: !iphone };
      if (where === "home") {
        Object.assign(got, { boLine: seen.boLine, boPets: seen.boPets, start: goes(seen.start), tryApp: goes(seen.tryApp), searchData: seen.os });
        Object.assign(wants, { start: device === "android" ? "play" : `${prefix}/sign-up`, tryApp: !phone ? "none" : iphone ? `${prefix}/welcome` : "play", searchData: "Android, Web" });
        // On an iPhone, whether the Bo lines show is printed, not judged.
        if (!iphone) Object.assign(wants, { boLine: true, boPets: true });
      }
      row(`${where} ${device} ${lang}`, got, wants);
      await page.screenshot({ path: join(out, `${where}-${device}-${lang}.png`), fullPage: true }); pictures++;
      await page.close(); await pause(1000);
    }
    console.log(`[EV]    ${device} ${lang}: requests that weren't a GET, stopped: ${stopped}`);

    // The ads and video link, with a label, as this device. An iPhone goes to the home page in the label's language, label kept.
    const label = `${lang}-portrait`, tag = `utm_source=youtube&utm_campaign=${label}`;
    const res = await ctx.request.get(`${origin}/api/get?c=${label}`, { maxRedirects: 0, failOnStatusCode: false });
    const loc = res.headers().location ?? "", to = goes(loc);
    if (!iphone) row(`ads link ${device} ${lang}`, { status: res.status(), to, labelKept: loc === `${PLAY}&hl=${lang}&referrer=${encodeURIComponent(tag)}` }, { status: 302, to: "play", labelKept: true });
    else {
      const got = { status: res.status(), to, labelKept: loc.endsWith(`?${tag}`), lands: "none", landsStatus: 0, labelThere: false };
      if (to === `/${lang}`) {
        const page = await ctx.newPage(), end = await page.goto(new URL(loc, origin).href, { waitUntil: "load", timeout: 45_000 });
        const first = end?.request().url() ?? "";
        Object.assign(got, { lands: goes(first), landsStatus: end?.status() ?? 0, labelThere: first.endsWith(`?${tag}`) }); await page.close();
      }
      row(`ads link ${device} ${lang}`, got, { status: 302, to: `/${lang}`, labelKept: true, lands: prefix || "/", landsStatus: 200, labelThere: true });
    }
    await ctx.close(); await pause(1000);
  }
  // "No empty gap": an iPhone's tallest empty stretch is no taller than the Android phone's on the same page.
  for (const lang of Object.keys(LANGS)) for (const where of ["home", "welcome"]) {
    const i = gaps[`iphone ${lang} ${where}`], a = gaps[`android ${lang} ${where}`];
    row(`gap ${where} ${lang}`, { iphone: i, android: a, fine: i >= 0 && a >= 0 && i <= a + 8 }, { fine: true });
  }
}

let browser;
try {
  console.log(`[EV] ${new Date().toISOString()} ${origin}`);
  await ready(); browser = await chromium.launch(); await check(browser);
  console.log(`[EV] ${new Date().toISOString()} RESULT OK ${good}, DIFFERENT ${bad}, pictures ${pictures}`);
} catch (e) { console.log(`[EV] STOP ${e?.name ?? "Error"}: ${String(e?.message ?? "").split("\n")[0].slice(0, 160)}`); bad = -1; }
await browser?.close();
process.exit(bad < 0 ? 2 : bad ? 1 : 0);
