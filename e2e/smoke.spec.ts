import { expect, test } from "@playwright/test";
import conditions from "../content/conditions.json";
import fr from "../src/messages/fr.json";
import th from "../src/messages/th.json";

// Smoke tests for the public site. They expect a test build, where gated
// pages render as drafts: a Vercel Preview, or a local/CI build made with
// NEXT_PUBLIC_SHOW_DRAFTS=1 npm run build. Everywhere else gated pages are
// 404s (fail closed), pinned by the pageGate unit tests.

const CANONICAL = "https://www.moodbow.com";
// The legal pages' state (the launch-step guard requires them live): the
// checks of /privacy and /terms follow it, so nothing here pins it
// (reviewer #100 B2).
const LEGAL = conditions["privacy-text-approved"].met && conditions["terms-text-approved"].met;

test.describe("home", () => {
  test("English at /", async ({ page }, testInfo) => {
    // The mobile project is a Pixel (Android): Start opens Google Play there (components/StartLink; UX, 12 Dec).
    const android = testInfo.project.name === "mobile";
    const play = conditions["play-live"].met;
    await page.goto("/");
    await expect(page).toHaveTitle("Moodbow — A private journal for your days");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // The store frames' look (launch readiness): the arc, the headline, the
    // three blocks and Private by design.
    await expect(page.getByTestId("moodbow-arc")).toBeVisible();
    await expect(page.getByTestId("moodbow-arc")).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your month, as a rainbow");
    // The web journal is live (launch step): Start and Sign in, no Coming
    // soon and no Get notified.
    // Start goes straight to Create account (1.3 §6).
    if (android && play) await expect(page.getByTestId("home-start")).toHaveAttribute("href", /^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.burrowsoft\.moodbow/);
    else await expect(page.getByTestId("home-start")).toHaveAttribute("href", "/sign-up");
    await expect(page.getByTestId("home-sign-in")).toHaveAttribute("href", "/sign-in");
    await expect(page.getByTestId("home-coming-soon")).toHaveCount(0);
    await expect(page.getByTestId("home-notify")).toHaveCount(0);
    // The writing block says Moodbow writes back only once AI is live (ai-live; the AI go-live, UX 23 Nov).
    const ai = conditions["ai-live"].met;
    for (const title of ["A 10-second check-in", ai ? "Write it. Moodbow writes back." : "Write about your day", "See what goes together in your days", "Private by design"]) {
      await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
    }
    // No AI claim while AI isn't live.
    await expect(page.getByText("Moodbow writes back")).toHaveCount(ai ? 1 : 0);
    if (!ai) await expect(page.getByText(/\bAI\b/)).toHaveCount(0);
    // Google Play's badge, big and first in the hero, once the listing is public (play-live); before it, a line of text.
    const storeLine = page.getByTestId("home-stores");
    if (play) await expect(page.getByTestId("home-store-play")).toBeVisible();
    else await expect(storeLine).toContainText("Coming soon to Google Play");
    await expect(storeLine.getByRole("link")).toHaveCount(Number(play));
    // Decision 274: under the buttons (and above the line of text, before the listing is public), muted; and no price anywhere on the page.
    const free = page.getByTestId("home-free");
    await expect(free).toHaveText("Free to journal. No ads, ever.");
    const [signIn, freeBox, stores] = await Promise.all([page.getByTestId("home-sign-in").boundingBox(), free.boundingBox(), storeLine.boundingBox()]);
    expect(freeBox!.y).toBeGreaterThanOrEqual(signIn!.y + signIn!.height);
    if (play) {
      // The badge sits above Start (the hero's main button); the free line stays under the buttons.
      const start = await page.getByTestId("home-start").boundingBox();
      expect(stores!.y + stores!.height).toBeLessThanOrEqual(start!.y);
    } else {
      expect(freeBox!.y + freeBox!.height).toBeLessThanOrEqual(stores!.y);
    }
    expect(await page.locator("main").innerText()).not.toMatch(/[€$£¥฿₫₹]|US\$|R\$|\d+[.,]\d{2}\b|a year\b/);
  });

  // The website offers no iPhone app (UX, 25 Dec): the web journal, nothing of a store, and no empty space where it was.
  test.describe("on an iPhone", () => {
    // The page goes by the browser's own words alone (components/DeviceOnly), so Chromium can say them.
    test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", viewport: { width: 390, height: 844 } });
    test("home and Welcome: the web journal, no store, no line about the app, no gap", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "mobile", "a phone, once");
      const stores = page.locator('a[href*="play.google.com"], a[href*="apple.com"]');
      await page.goto("/");
      for (const id of ["home-stores", "home-new-bo2", "home-meet-bo"]) await expect(page.getByTestId(id)).toHaveCount(0);
      await expect(stores).toHaveCount(0);
      await expect(page.locator('meta[name="apple-itunes-app"]')).toHaveCount(0);
      await expect(page.getByTestId("home-start")).toHaveAttribute("href", "/sign-up");
      await expect(page.getByTestId("try-app")).toHaveAttribute("href", "/welcome");
      // From the hero's words to the buttons, to the free line, to the first card.
      const boxes = await Promise.all([page.locator("main h1 + p"), page.getByTestId("home-start"), page.getByTestId("home-sign-in"), page.getByTestId("home-free"), page.getByTestId("home-feature-checkIn")].map((l) => l.boundingBox()));
      const [words, start, signIn, free, card] = boxes.map((b) => ({ top: b!.y, bottom: b!.y + b!.height }));
      for (const [above, below] of [[words, start], [signIn, free], [free, card]]) {
        expect(below.top - above.bottom).toBeGreaterThanOrEqual(0);
        expect(below.top - above.bottom).toBeLessThanOrEqual(64);
      }
      await page.goto("/welcome");
      await expect(page.getByTestId("welcome-column")).toBeVisible();
      await expect(page.getByTestId("welcome-stores")).toHaveCount(0);
      await expect(stores).toHaveCount(0);
      await expect(page.locator('meta[name="apple-itunes-app"]')).toHaveCount(0);
    });
  });

  // Before any script runs, the stylesheet hides them on an iPhone or iPad: only browsers there know
  // -webkit-touch-callout. Chromium can't apply that rule, so it's read in the files the page loads.
  test("the stylesheet hides the app's parts on an iPhone, after the class it undoes", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "the same files everywhere; once is enough");
    await page.goto("/");
    const files = await page.locator('link[rel="stylesheet"]').evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
    const css = (await Promise.all(files.map(async (file) => (await page.request.get(file)).text()))).join("\n");
    const box = css.search(/\.contents\s*\{\s*display:\s*contents\b/);
    const hidden = css.search(/@supports\s*\(-webkit-touch-callout:\s*none\)\s*\{(?:[^{}]*\{)?\s*display:\s*none\b/);
    expect(box).toBeGreaterThan(-1);
    expect(hidden).toBeGreaterThan(box);
  });

  test("200% zoom on a phone (a 160 px page): nothing scrolls sideways (Web Tester, #65)", async ({ page }) => {
    await page.setViewportSize({ width: 160, height: 640 });
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const start = await page.getByTestId("home-start").boundingBox();
    expect(start!.x + start!.width).toBeLessThanOrEqual(160);
  });

  test("200% zoom on a phone (a 160 px page): the other public pages and languages don't scroll sideways either", async ({ page }) => {
    await page.setViewportSize({ width: 160, height: 640 });
    for (const path of ["/help", "/help/getting-started", "/privacy", "/terms", "/support", "/account-deletion", "/de", "/it", "/fr", "/es", "/pt-br", "/th"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });

  test("security headers: an enforced per-request CSP nonce on every script, no violations, and Permissions-Policy (audit A1 + A2)", async ({ page, request }) => {
    // Enforced: anything the policy misses is blocked, so count violations.
    await page.addInitScript(() => {
      const w = window as unknown as { cspViolations: string[] };
      w.cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => w.cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const violations = () => page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);
    const res = await page.goto("/");
    expect(res!.headers()["content-security-policy-report-only"]).toBeUndefined();
    const csp = res!.headers()["content-security-policy"];
    expect(csp).toBeTruthy();
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain("frame-ancestors 'none'");
    // Every script Next and the layout render carries this request's nonce.
    // The JSON-LD data block (live platforms, #89) isn't executed, so the CSP
    // doesn't apply to it.
    const scripts = await page.locator('script:not([type="application/ld+json"])').evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).nonce));
    expect(scripts.length).toBeGreaterThan(0);
    for (const n of scripts) expect(n).toBe(nonce);
    await page.waitForLoadState("networkidle");
    expect(await violations()).toEqual([]);
    // The 404 page too (rendered per request, not prerendered: Web Tester, #69).
    const missing = await page.goto("/this-page-does-not-exist");
    expect(missing!.status()).toBe(404);
    const missingNonce = missing!.headers()["content-security-policy"].match(/'nonce-([^']+)'/)?.[1];
    const missingScripts = await page.locator("script").evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).nonce));
    expect(missingScripts.length).toBeGreaterThan(0);
    for (const n of missingScripts) expect(n).toBe(missingNonce);
    await page.waitForLoadState("networkidle");
    expect(await violations()).toEqual([]);
    // A fresh nonce per request.
    const again = (await request.get("/")).headers()["content-security-policy"];
    expect(again.match(/'nonce-([^']+)'/)?.[1]).not.toBe(nonce);
    const permissions = res!.headers()["permissions-policy"];
    expect(permissions).toContain("camera=()");
    expect(permissions).toContain("geolocation=()");
    expect(permissions).toContain("web-share=(self)");
  });

  test("SEO tags use the www canonical host", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", CANONICAL);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", CANONICAL);
    // The launch image once the web journal is live (metadata.ts).
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `${CANONICAL}/og-launch.png`);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute("href", CANONICAL);
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute("href", CANONICAL);
    await expect(page.locator('link[rel="alternate"][hreflang="th"]')).toHaveCount(1);
    await page.goto("/support");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${CANONICAL}/support`);
  });

  test("the og image and icons are served", async ({ request }) => {
    for (const path of ["/og-image.png", "/og-launch.png", "/favicon.ico", "/favicon.svg", "/apple-touch-icon.png", "/manifest.webmanifest"]) {
      expect((await request.get(path)).status(), path).toBe(200);
    }
  });

  test("visit counts: no analytics script on a test build (production only), even with campaign labels", async ({ page }) => {
    for (const path of ["/?utm_source=ig&utm_campaign=launch", "/support", "/app"]) {
      await page.goto(path);
      await expect(page.locator('script[src*="/_vercel/insights"], script[src*="va.vercel-scripts"]'), path).toHaveCount(0);
    }
  });
});

// French, Spanish, Portuguese, German, Thai, Vietnamese and Indonesian are offered (Thai: thai-offered-live,
// with the native read). Italian, behind it-offered-live, is still a draft: served on this draft build
// (NEXT_PUBLIC_SHOW_DRAFTS=1), never offered.
test.describe("language: the offered ones, and Italian as a draft", () => {
  test("a French browser lands on French; the switcher lists what's offered, not the drafts", async ({ browser }) => {
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/fr$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    const switcher = page.locator('footer nav [lang]');
    await expect(switcher).toHaveCount(8);
    await expect(page.locator('footer nav [lang="de"]')).toHaveCount(1);
    await expect(page.locator('footer nav [lang="vi"]')).toHaveCount(1);
    await expect(page.locator('footer nav [lang="id"]')).toHaveCount(1);
    await expect(page.locator('footer nav [lang="th"]')).toHaveCount(1);
    await expect(page.locator('footer nav [lang="it"]')).toHaveCount(0);
    await context.close();
  });

  // German (de-offered-live): a German browser lands on /de, as French does above. The browser sends its own
  // Accept-Language from its locale; exact header lists (q-values) are in src/proxy.de.test.ts.
  for (const locale of ["de", "de-AT", "de-CH"]) {
    test(`a German browser (${locale}) lands on German; the switcher lists the offered eight`, async ({ browser }) => {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      await page.goto("/");
      await expect(page).toHaveURL(/\/de$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page.locator('footer nav [lang]')).toHaveCount(8);
      await context.close();
    });
  }

  // Thai, Vietnamese and Indonesian (decisions 273 and 275): a browser in each lands on its route, with hreflang to it.
  for (const [locale, route] of [["th-TH", "th"], ["vi-VN", "vi"], ["id-ID", "id"]]) {
    test(`a ${locale} browser lands on /${route}; it's in the switcher and the hreflang`, async ({ browser }) => {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      await page.goto("/");
      await expect(page).toHaveURL(new RegExp(`/${route}$`));
      await expect(page.locator("html")).toHaveAttribute("lang", route);
      await expect(page.locator('footer nav [lang]')).toHaveCount(8);
      await expect(page.locator(`link[rel="alternate"][hreflang="${route}"]`)).toHaveCount(1);
      await context.close();
    });
  }

  test("/it: the home page in Italian, a draft: not in the switcher, no hreflang to it", async ({ page }) => {
    const res = await page.goto("/it");
    expect(res?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    await expect(page.locator('footer nav [lang="it"]')).toHaveCount(0);
    await page.goto("/");
    await expect(page.locator('link[rel="alternate"][hreflang="it"]')).toHaveCount(0);
    await expect(page.locator('link[rel="alternate"][hreflang="th"]')).toHaveCount(1);
  });

  test("/help/backing-up: the steps keep their numbers (an ol in help or legal text)", async ({ page }) => {
    const res = await page.goto("/help/backing-up");
    expect(res?.status()).toBe(200);
    const steps = page.locator(".legal-prose ol");
    await expect(steps).toHaveCSS("list-style-type", "decimal");
    await expect(steps.locator("li")).toHaveCount(4);
    // The bullets stay as they were.
    await page.goto("/help/getting-started");
    await expect(page.locator(".legal-prose ul").first()).toHaveCSS("list-style-type", "disc");
  });

  // axe scrollable-region-focusable at 390 px (Web Tester): the tables
  // scroll inside a focusable, named region; the page itself doesn't.
  test("/privacy at 390 px: each table scrolls in a region the keyboard reaches", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const res = await page.goto("/privacy");
    expect(res?.status()).toBe(200);
    const regions = page.locator(".legal-prose .table-scroll");
    await expect(regions).toHaveCount(2);
    for (const region of await regions.all()) {
      await expect(region).toHaveAttribute("role", "region");
      await expect(region).toHaveAttribute("tabindex", "0");
      await expect(region).toHaveAttribute("aria-label", /\S/);
      await expect(region.locator("table")).toHaveCount(1);
      await expect(region).toHaveCSS("overflow-x", "auto");
      await region.focus();
      await expect(region).toBeFocused();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  // UX (mw320, Web Tester): at 320 px a row stacks into a block, each cell under its column's name, and
  // nothing scrolls sideways inside the table's box. From 480 px (30rem) it's the table as before; with
  // 200 % text the blocks go on up to 960 px (UX, #525).
  test("/privacy at 320 px: table rows stack, each cell under its column's name; a table from 480 px", async ({ page, browserName }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    expect((await page.goto("/privacy"))?.status()).toBe(200);
    const narrow = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLTableCellElement>(".legal-prose td")];
      const header = (td: HTMLTableCellElement) => td.closest("table")!.querySelectorAll("thead th")[td.cellIndex]?.textContent?.trim();
      return {
        cells: cells.length,
        blocks: cells.filter((td) => getComputedStyle(td).display === "block").length,
        labelled: cells.filter((td) => td.dataset.label && td.dataset.label === header(td) && getComputedStyle(td, "::before").content !== "none").length,
        sideways: [...document.querySelectorAll<HTMLElement>(".legal-prose .table-scroll")].filter((box) => box.scrollWidth > box.clientWidth).length,
        past: cells.filter((td) => td.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).length,
      };
    });
    expect(narrow.cells).toBeGreaterThan(0);
    expect(narrow).toEqual({ cells: narrow.cells, blocks: narrow.cells, labelled: narrow.cells, sideways: 0, past: 0 });
    await page.setViewportSize({ width: 480, height: 800 });
    expect(await page.evaluate(() => [...document.querySelectorAll(".legal-prose td")].every((td) => getComputedStyle(td).display === "table-cell" && getComputedStyle(td, "::before").content === "none"))).toBe(true);
    if (browserName !== "chromium") return;
    // 200 % text (Chrome's text size, Page.setFontSizes): blocks at 600 px, nothing sideways; a table at 960 px.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
    await page.setViewportSize({ width: 600, height: 800 });
    await page.reload();
    const large = await page.evaluate(() => ({
      table: [...document.querySelectorAll(".legal-prose td")].filter((td) => getComputedStyle(td).display !== "block").length,
      sideways: [...document.querySelectorAll<HTMLElement>(".legal-prose .table-scroll")].filter((box) => box.scrollWidth > box.clientWidth).length,
    }));
    expect(large).toEqual({ table: 0, sideways: 0 });
    await page.setViewportSize({ width: 960, height: 800 });
    expect(await page.evaluate(() => [...document.querySelectorAll(".legal-prose td")].every((td) => getComputedStyle(td).display === "table-cell"))).toBe(true);
  });

  // Vitor, UX & PM 2026-11-06: on phone widths only, every public page.
  test("Try the app: in the footer on a phone width, not on a desktop", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 640 });
    // On Android (the mobile project is a Pixel 7) it's the Play listing once that's public (play-live, group 5;
    // TryAppButton); anywhere else, and before, Welcome.
    const href = conditions["play-live"].met && testInfo.project.name === "mobile" ? "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow" : "/welcome";
    for (const path of ["/", "/help", "/privacy", "/terms"]) {
      await page.goto(path);
      const button = page.getByTestId("try-app");
      await expect(button, path).toBeVisible();
      await expect(button, path).toHaveAttribute("href", href);
      expect((await button.boundingBox())?.height ?? 0, path).toBeGreaterThanOrEqual(44);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
    // 200% zoom on a phone: it wraps, and nothing scrolls sideways.
    await page.setViewportSize({ width: 160, height: 640 });
    await page.goto("/");
    await expect(page.getByTestId("try-app")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByTestId("try-app")).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    if (href === "/welcome") {
      await page.getByTestId("try-app").click();
      await expect(page).toHaveURL(/\/welcome$/);
    } else {
      // The Play listing is another site (its link is checked above), so Welcome is opened directly.
      await page.goto("/welcome");
    }
    // Welcome itself never offers Try the app.
    await expect(page.getByTestId("try-app")).toHaveCount(0);
    // Mid sign-in, it's a link away from what the person is doing.
    await page.goto("/sign-in");
    await expect(page.getByTestId("try-app")).toHaveCount(0);
  });

  test("/th/help/getting-started: the Thai article", async ({ page }) => {
    const res = await page.goto("/th/help/getting-started");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("เริ่มต้นใช้ Moodbow");
  });

  test("/privacy/next on a draft build: the coming text, a line about it, a way to today's, not indexed", async ({ page }) => {
    const res = await page.goto("/privacy/next");
    expect(res?.status()).toBe(200);
    await expect(page.getByTestId("privacy-next-line")).toBeVisible();
    await expect(page.getByTestId("privacy-next-current")).toHaveAttribute("href", "/privacy");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    // The coming text is the policy with the AI features in (COMING_POLICY, the AI notice), which
    // /privacy hides until ai-live: What changed and the withdraw line.
    await expect(page.locator(".legal-prose")).toContainText("Moodbow now offers optional AI features");
    await expect(page.locator(".legal-prose")).toContainText("withdraw your AI consent");
  });

  test("/th/privacy: the English text under the Thai line, as /privacy is (draft or live)", async ({ page }) => {
    const res = await page.goto("/th/privacy");
    expect(res?.status()).toBe(200);
    await expect(page.getByTestId("page-notice")).toHaveText("หน้านี้มีให้อ่านเป็นภาษาอังกฤษ");
    await expect(page.locator("article")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moodbow Privacy Policy");
    await expect(page.getByTestId("draft-banner")).toHaveCount(LEGAL ? 0 : 1);
  });

  // A help page (UX, 20 Nov), in each offered language's words: Thai is offered (#477), so /th is the Thai page with
  // no "in English" line, as /fr is (large-text.spec.ts).
  test("/th/account-deletion: the Thai page, no English notice", async ({ page }) => {
    const res = await page.goto("/th/account-deletion");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ลบบัญชี Moodbow ของคุณ");
    await expect(page.getByTestId("page-notice")).toHaveCount(0);
    await expect(page.locator("article")).not.toHaveAttribute("lang", "en");
    await expect(page.getByTestId("backups-line")).toHaveText("สำเนาในข้อมูลสำรองที่เข้ารหัสของเราจะถูกลบโดยอัตโนมัติภายใน 8 วัน");
  });
});

test.describe("support", () => {
  test("shows the support email", async ({ page }) => {
    await page.goto("/support");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Support");
    await expect(page.getByRole("link", { name: "support@moodbow.com" })).toHaveAttribute("href", "mailto:support@moodbow.com");
    await expect(page.getByText("Email: support@moodbow.com")).toBeVisible();
  });
});

test.describe("the live legal pages and account deletion (decision 164)", () => {
  for (const [path, heading] of [
    ["/privacy", "Moodbow Privacy Policy"],
    ["/terms", "Moodbow Terms of Use"],
  ] as const) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.locator('[data-content="article"]')).toHaveCount(1);
      if (LEGAL) {
        await expect(page.getByTestId("draft-banner")).toHaveCount(0);
        await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
      } else {
        await expect(page.getByTestId("draft-banner")).toBeVisible();
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
      }
    });
  }

  test("the live privacy text: unmet pending blocks hidden, met ones shown, no to-confirm marks", async ({ page }) => {
    await page.goto("/privacy");
    const article = page.locator('[data-content="article"]');
    await expect(article.getByRole("heading", { level: 2, name: "The short version" })).toBeVisible();
    await expect(article.getByText("Last updated: 24 December 2026")).toBeVisible();
    // Cookie-free usage counts (web-analytics, Vitor approved the wording 12 Dec): the met block is live.
    if (conditions["web-analytics"].met) await expect(article).toContainText("Usage counts (website and web journal):");
    // Daily pet counts (Bo 2.0 spec §J): the Technical logs sentence covers pets too, which ones lead to Plus (the owner approved, 14 Dec), and how often the pet is hidden (15 Dec).
    await expect(article).toContainText("which pets are looked at, chosen and shown each day, and which ones lead to Plus, and how many times the pet is hidden or shown again, by platform,");
    // Every cookie the website sets, as the policy names them (the full-app audit, round 1, item 1).
    await expect(article).toContainText("one that keeps you signed in, one that remembers the language you chose, one that remembers list or calendar view, and, for a minute after you delete your account, one that tells your browser to clear its copies.");
    // The help card's country fallback, as the policy says it (decision 245, #269).
    await expect(article).toContainText("To show helplines near you when we don't know your country, we use the country your connection comes from, at that moment only; it isn't stored.");
    // The Plus payments row of the processors table shows with the web's or the app's Plus (app-plus, group 5).
    if (conditions.plus.met || conditions["app-plus"].met) await expect(article).toContainText("Google Play, Apple App Store");
    else await expect(article).not.toContainText("Google Play, Apple App Store");
    await expect(article).toContainText("disappear automatically within 8 days");
    // AI off: no line may point at a Me → AI screen (decision 69). AI live (ai-live): the AI lines are
    // in, the withdraw line among them.
    if (conditions["ai-live"].met) await expect(article).toContainText("withdraw your AI consent");
    else await expect(article).not.toContainText("Me → AI");
    // What stays on the device, as the 0.9 app has it (Vitor's "ok device
    // sentences"): the app-lock PIN and the share cards.
    await expect(article).toContainText("unsent drafts, your app-lock PIN, the hearts you put on messages, and the share cards you create.");
    // UX resolved every to-confirm mark (decision 67).
    await expect(article.locator("mark.legal-todo")).toHaveCount(0);
    // The draft panel (unmet pending blocks) exists only while it's a draft.
    const panel = page.getByTestId("legal-hidden");
    if (LEGAL) await expect(panel).toHaveCount(0);
    else await expect(panel).toContainText("purchases");
    await expect(article.getByTestId("legal-hidden")).toHaveCount(0);
    await page.goto("/terms");
    await expect(page.locator('[data-content="article"]')).not.toContainText("AI credits");
  });

  // RCW 19.373: the link must be on the homepage, and that means any page where
  // personal information is collected.
  test("the Consumer Health Data policy: its page, and its link on every page that collects anything", async ({ page }) => {
    for (const path of ["/", "/welcome", "/consent", "/sign-in", "/forgot-password", "/help", "/support", "/privacy", "/terms", "/fr", "/fr/consent", "/es/sign-in"]) {
      await page.goto(path);
      await expect(page.getByRole("contentinfo").locator('a[href$="/consumer-health-data"]'), path).toBeVisible();
    }
    // Sign-up is reached through Consent.
    await page.goto("/consumer-health-data");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moodbow: Consumer Health Data Privacy Policy");
    await expect(page.locator('[data-content="article"]')).toContainText("We answer within 10 days");
    await page.goto("/fr/consumer-health-data");
    await expect(page.getByTestId("page-notice")).toHaveText(fr.legal.legalEnglishOnly);
    await expect(page.locator('[data-content="article"]')).toContainText("We answer within 10 days");
  });

  test("the footer links only live pages: account deletion, and the legal pages once live", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "Support" })).toBeVisible();
    await expect(footer.getByRole("link", { name: "Delete your account" })).toHaveAttribute("href", "/account-deletion");
    for (const name of ["Privacy", "Terms"]) {
      await expect(footer.getByRole("link", { name, exact: true })).toHaveCount(LEGAL ? 1 : 0);
    }
  });

  test("/account-deletion is live: the page, no draft banner", async ({ page }) => {
    await page.goto("/account-deletion");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Delete your Moodbow account");
    await expect(page.getByTestId("draft-banner")).toHaveCount(0);
    await expect(page.locator('[data-content="article"]')).toHaveCount(1);
  });

  test("account deletion: the PM's copy, support email, the 8-day backups line (decisions 44 + 84)", async ({ page }) => {
    await page.goto("/account-deletion");
    await expect(page.getByText("In the app or on the web: open Me → Delete account, type DELETE, and confirm.")).toBeVisible();
    await expect(page.getByRole("link", { name: "support@moodbow.com" })).toHaveAttribute("href", "mailto:support@moodbow.com");
    await expect(page.getByTestId("backups-line")).toHaveText("Copies in our encrypted backups are removed automatically within 8 days.");
  });
});

test.describe("email confirmed", () => {
  test("success", async ({ page }) => {
    await page.goto("/email-confirmed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Email confirmed.");
    // The web journal is live (decision 134): it moves on. No session here
    // (no Supabase in this build), so to sign in, with Continue and the
    // countdown.
    await expect(page.getByText("You're all set.")).toBeVisible();
    await expect(page.getByTestId("email-confirmed-countdown")).toBeVisible();
    await expect(page.getByTestId("email-confirmed-continue")).toHaveAttribute("href", "/sign-in");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });

  test("an expired link shows the error and the token is removed from the URL", async ({ page }) => {
    await page.goto("/email-confirmed?code=abc#error=access_denied&error_code=otp_expired&error_description=expired");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired or was already used.");
    await expect(page.getByText("Open Moodbow and ask for a new one.")).toBeVisible();
    await expect(page).toHaveURL(/\/email-confirmed$/);
  });

  test("a successful link with tokens is cleaned too", async ({ page }) => {
    await page.goto("/email-confirmed#access_token=secret&type=signup");
    await expect(page.getByTestId("email-confirmed-ok")).toBeVisible();
    await expect(page).toHaveURL(/\/email-confirmed$/);
  });
});

test.describe("static files", () => {
  test("assetlinks.json is JSON, an empty list, and not redirected", async ({ request }) => {
    const res = await request.get("/.well-known/assetlinks.json", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/json");
    expect(await res.json()).toEqual([]);
  });

  test("apple-app-site-association is JSON with no app claims yet, and not redirected", async ({ request }) => {
    const res = await request.get("/.well-known/apple-app-site-association", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/json");
    expect(await res.json()).toEqual({ applinks: { details: [] } });
  });

  test("the email logo is a 320×65 PNG, cached, not redirected", async ({ request }) => {
    const res = await request.get("/email/moodbow-logo.png", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    expect(res.headers()["cache-control"]).toContain("max-age=2592000");
    const png = await res.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 65]);
  });

  test("robots.txt points to the sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("Allow: /");
    expect(body).toMatch(/^Disallow: \/app$/m);
    expect(body).toContain("Disallow: /auth/");
    expect(body).toContain(`Sitemap: ${CANONICAL}/sitemap.xml`);
  });

  test("sitemap.xml lists only live pages", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain(`<loc>${CANONICAL}/</loc>`);
    expect(body).toContain(`<loc>${CANONICAL}/support</loc>`);
    // Live: Help (decision 212) and the account-deletion page; the legal
    // pages once met. Whole addresses: Help's /help/privacy-and-data is listed too.
    expect(body).toContain(`<loc>${CANONICAL}/help</loc>`);
    expect(body).toContain(`<loc>${CANONICAL}/account-deletion</loc>`);
    for (const legal of ["/privacy", "/terms"]) {
      expect(body.includes(`<loc>${CANONICAL}${legal}</loc>`), legal).toBe(LEGAL);
    }
    // Thai is offered (#477); Italian, the one language still a draft, is never listed.
    expect(body).toContain(`<loc>${CANONICAL}/th</loc>`);
    for (const hidden of ["/email-confirmed", "/it"]) {
      expect(body, hidden).not.toContain(`<loc>${CANONICAL}${hidden}</loc>`);
    }
    expect(body).not.toContain(`${CANONICAL}/it/`);
  });
});

test("unknown pages are a 404 with the site's not-found page", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
});

test.describe("404s are server-rendered (no JS)", () => {
  test.use({ javaScriptEnabled: false });

  // /xx: a language we don't have (/th is a draft on this build).
  for (const path of ["/no-such-page", "/xx"]) {
    test(path, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
      await expect(page.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
      await expect(page.getByRole("link", { name: "Support" })).toHaveAttribute("href", "/support");
      await expect(page).toHaveTitle("Page not found · Moodbow");
      await expect(page.getByText("This page doesn't exist or has moved.")).toBeVisible();
    });
  }

  // In the address's language (lib/pageLocale.ts; the Web Tester, 21 Dec): the text, lang and title, and links that
  // keep the prefix. Every language is served on this build (drafts included).
  for (const [locale, m] of [["fr", fr], ["th", th]] as const) {
    test(`/${locale}/no-such-page: in ${locale}, links keeping /${locale}`, async ({ page }) => {
      const res = await page.goto(`/${locale}/no-such-page`);
      expect(res?.status()).toBe(404);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(m.notFound.title);
      await expect(page.getByText(m.notFound.body)).toBeVisible();
      await expect(page.getByRole("link", { name: m.notFound.home, exact: true })).toHaveAttribute("href", `/${locale}`);
      await expect(page.getByRole("link", { name: m.common.support, exact: true })).toHaveAttribute("href", `/${locale}/support`);
      await expect(page.getByRole("link", { name: m.common.homeAria, exact: true })).toHaveAttribute("href", `/${locale}`);
      await expect(page).toHaveTitle(m.meta.pageTitle.replace("{title}", m.notFound.title));
    });
  }

  // A Help article that's missing or not out yet: the not-found page in the raw HTML, never Next's bare error shell
  // (html id="__next_error__", no title, no h1; the Web Tester, 15 Nov). "Not out yet" is the first of these whose
  // conditions are all still unmet on this build, so a flip never breaks it (ai-reflections and your-week came out with
  // the AI go-live). Never bo: its article follows Bo's own gate, readable on a draft build, as CI's is.
  const notOut = (
    [
      ["me-picture", ["me-picture-live", "app-me-picture"]],
      ["calming-sounds", ["sounds-live", "app-sounds"]],
      ["your-year", ["year-review-live"]],
      ["mood-prompts", ["mood-prompts-live", "app-mood-prompts"]],
    ] as const
  ).find(([, ids]) => ids.every((id) => !conditions[id].met))?.[0];
  const missing = ["/help/no-such-article", "/es/help/no-such-article", ...(notOut ? [`/help/${notOut}`, `/es/help/${notOut}`] : [])];
  for (const path of missing) {
    test(`help 404 ${path}`, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(404);
      const html = await res.text();
      expect(html).not.toContain("__next_error__");
      expect(html).toMatch(/<title>[^<]+ · Moodbow<\/title>/);
      expect(html).toMatch(/<h1[^>]*>[^<]+<\/h1>/);
      if (!path.startsWith("/es/")) expect(html).toContain("<title>Page not found · Moodbow</title>");
    });
  }

  // Out with the app (group 5: app-safety-plan, app-letters): these articles render, server-side, with their heading.
  for (const [path, title] of [["/help/safety-plan", "My safety plan"], ["/help/letters", "Letters to future me"], ["/es/help/safety-plan", "Mi plan de seguridad"]] as const) {
    test(`help article out with the app ${path}`, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).not.toContain("__next_error__");
      expect(html).toMatch(new RegExp(`<h1[^>]*>(?:<[^>]+>)*${title}`));
    });
  }

  // An article's address is lowercase (UX, 15 Nov): capitals get a 308 to it, query kept.
  test("help /help/Tags → 308 → /help/tags → 200", async ({ request }) => {
    const res = await request.get("/help/Tags", { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(new URL(res.headers()["location"], "http://x").pathname).toBe("/help/tags");
    const page = await request.get("/help/Tags");
    expect(page.status()).toBe(200);
    expect(page.url()).toMatch(/\/help\/tags$/);
    expect(await page.text()).toContain("<title>Tags · Moodbow</title>");
  });

  test("help /es/help/Get-Help-Now?country=TH keeps the country", async ({ request }) => {
    const res = await request.get("/es/help/Get-Help-Now?country=TH", { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    const to = new URL(res.headers()["location"], "http://x");
    expect(to.pathname + to.search).toBe("/es/help/get-help-now?country=TH");
  });
});

// Auth email links (W5). Real tokens are tested on the Preview (staging);
// here the build has no Supabase env, so every link fails closed.
test.describe("auth links", () => {
  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("the confirm button still works (no Origin: null 500)", async ({ page }) => {
      await page.goto("/auth/confirm?token_hash=a1b2c3d4e5f60718293a4b5c6d7e8f90&type=signup");
      const [response] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByRole("button", { name: "Confirm email" }).click()]);
      expect(response.status()).toBeLessThan(500);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired or was already used.");
    });
  });

  test("/auth/confirm shows one button; only the click verifies (no env here → expired, clean URL)", async ({ page }) => {
    await page.goto("/auth/confirm?token_hash=a1b2c3d4e5f60718293a4b5c6d7e8f90&type=signup");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confirm your email");
    await expect(page.getByText("One tap and your Moodbow journal is ready.")).toBeVisible();
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired or was already used.");
    await expect(page).toHaveURL(/\/email-confirmed$/);
  });

  test("/auth/confirm copy per type, and bad links show the expired copy", async ({ page }) => {
    await page.goto("/auth/confirm?token_hash=a1b2c3d4e5f60718293a4b5c6d7e8f90&type=recovery");
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
    await page.goto("/auth/confirm?token_hash=a1b2c3d4e5f60718293a4b5c6d7e8f90&type=email_change");
    // Neutral for a first email (an app backup) and a change alike (UX, decision 216).
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confirm your email");
    await expect(page.getByRole("button", { name: "Confirm email" })).toBeVisible();
    await page.goto("/auth/confirm?type=signup");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired or was already used.");
    await expect(page.getByRole("button")).toHaveCount(0);
  });

  test("every page: origin-only referrers (decision 79), never framed, no sniffing", async ({ request }) => {
    for (const path of ["/", "/support", "/sign-in", "/welcome", "/email-confirmed?code=abc"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()["referrer-policy"], path).toBe("strict-origin");
      expect(res.headers()["x-frame-options"], path).toBe("DENY");
      expect(res.headers()["x-content-type-options"], path).toBe("nosniff");
    }
  });

  test("/auth/confirm: GET is a plain page, origin-only referrers, noindex", async ({ request, page }) => {
    const res = await request.get("/auth/confirm?token_hash=a1b2c3d4e5f60718293a4b5c6d7e8f90&type=signup", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["referrer-policy"]).toBe("strict-origin");
    await page.goto("/auth/confirm?token_hash=a1b2c3d4e5f60718293a4b5c6d7e8f90&type=signup");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });

  test("/auth/reset-password without the recovery session shows the expired copy", async ({ page }) => {
    await page.goto("/auth/reset-password");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired or was already used.");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });

  test("/auth/reset-password?status=changed shows the success copy", async ({ page }) => {
    await page.goto("/auth/reset-password?status=changed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Password changed");
    await expect(page.getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("reset-done")).toHaveText(
      "Your password was changed, and you've been signed out on all your devices. Sign in with your new password in the app or on the web.",
    );
  });

  test("email change results", async ({ page }, testInfo) => {
    await page.goto("/email-confirmed?result=email_changed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your email address is confirmed.");
    await expect(page.getByText("Use it next time you sign in.", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/email-confirmed$/);
    // Stays put: no countdown into the web journal (decision 216, UX).
    await expect(page.getByTestId("email-confirmed-countdown")).toHaveCount(0);
    // Back to the app (app-open-link met, 0.9.3 (4)): "Open Moodbow" on
    // Android (the mobile project is a Pixel 7), the line everywhere else.
    if (testInfo.project.name === "mobile") {
      await expect(page.getByTestId("email-confirmed-open-app")).toHaveText("Open Moodbow");
      await expect(page.getByTestId("email-confirmed-open-app")).toHaveAttribute("href", /^intent:\/\/app\/me\/backup#Intent;scheme=moodbow;package=com\.burrowsoft\.moodbow(\.staging)?;/);
      // No app: the Play listing once it's public (play-live, group 5; lib/stores openAppFallback), before that
      // back to this page on this host.
      const href = (await page.getByTestId("email-confirmed-open-app").getAttribute("href")) ?? "";
      const fallback = decodeURIComponent(/S\.browser_fallback_url=([^;]+)/.exec(href)?.[1] ?? "");
      expect(fallback).toBe(conditions["play-live"].met ? "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow" : `${new URL(page.url()).origin}/email-confirmed?result=email_changed&app=missing`);
      await expect(page.getByTestId("email-confirmed-app-line")).toHaveCount(0);
    } else {
      await expect(page.getByTestId("email-confirmed-app-line")).toHaveText("Open the Moodbow app to finish backing up.");
      await expect(page.getByTestId("email-confirmed-open-app")).toHaveCount(0);
    }
    // Back as that fallback: only the confirmation, on every device (UX).
    await page.goto("/email-confirmed?result=email_changed&app=missing");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your email address is confirmed.");
    await expect(page.getByText("Use it next time you sign in.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("email-confirmed-open-app")).toHaveCount(0);
    await expect(page.getByTestId("email-confirmed-app-line")).toHaveCount(0);
    await page.goto("/email-confirmed?result=email_change_pending");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Almost done.");
  });
});

// The web journal shell (W0), behind web-journal-live (drafts on test
// builds). No Supabase env here: signed-out paths and fail-closed errors.
// Signed-in rows run on the Preview against staging.
test.describe("web journal (signed out)", () => {
  test("/app sends a signed-out visitor to sign-in", async ({ page }) => {
    await page.goto("/app/me");
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });

  test("sign-in validates the email, then fails closed", async ({ page }) => {
    await page.goto("/sign-in");
    // 1.4.4 A3: empty fields are named, never a wrong-password line.
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("signin-error")).toHaveText("Enter your email");
    await expect(page.getByLabel("Email")).toBeFocused();
    await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel("Email").fill("w0@example.invalid");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("signin-error")).toHaveText("Enter your password");
    await expect(page.getByLabel("Password")).toBeFocused();
    await expect(page.getByLabel("Password")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Email")).not.toHaveAttribute("aria-invalid");
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByLabel("Password").fill("whatever-123");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("signin-error")).toHaveText("Enter a valid email");
    await page.getByLabel("Email").fill("w0@example.invalid");
    await page.getByLabel("Password").fill("whatever-123");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("signin-error")).toHaveText("Something went wrong. Please try again.");
  });

  test("forgot password: link from sign-in, validation, always the neutral answer", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reset your password");
    await page.getByLabel("Email").fill("nope");
    await page.getByRole("button", { name: "Send link" }).click();
    await expect(page.getByTestId("forgot-error")).toHaveText("Enter a valid email");
    await page.getByLabel("Email").fill("w0@example.invalid");
    await page.getByRole("button", { name: "Send link" }).click();
    // Always the neutral answer (no account enumeration), even without Supabase.
    await expect(page.getByTestId("reset-sent")).toHaveText("If an account exists for w0@example.invalid, a link is on its way.");
    await expect(page.getByTestId("reset-sent-hint")).toHaveText("Didn't get it? Check your spam folder, or try again in a few minutes.");
  });
});

// #248: help is on the safety path, so it can't wait for the page's scripts, or need them at all.
test.describe("help with no script at all", () => {
  test.use({ javaScriptEnabled: false });
  // Create account carries the consents now (1.3 §6): help before anything is agreed is there.
  // Welcome too (round 3, batch E): its lifebuoy is a real link to the help page.
  for (const [path, id] of [["/sign-in", "sign-in-get-help"], ["/forgot-password", "forgot-get-help"], ["/sign-up", "signup-get-help"], ["/welcome", "welcome-help"]]) {
    for (const language of ["", "/fr", "/es", "/pt-br", "/de"]) {
      test(`${language}${path}: the help button leads to a page with the way to a helpline`, async ({ page }) => {
        await page.goto(`${language}${path}`);
        await page.getByTestId(id).click();
        await expect(page).toHaveURL(new RegExp(`${language}/help/get-help-now$`));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator("[data-content=article]")).not.toBeEmpty();
        await expect(page.getByTestId("help-now-find-helpline")).toHaveAttribute("href", /^https:/);
      });
    }
  }
});

test.describe("the help page's numbers, with no script at all", () => {
  test.use({ javaScriptEnabled: false });
  test("a country on the list gets its numbers and the directory, in the page's language", async ({ page }) => {
    await page.goto("/fr/help/get-help-now?country=TH");
    await expect(page.getByTestId("help-now-call-helpline")).toHaveAttribute("href", "tel:1323");
    await expect(page.getByTestId("help-now-call-emergency")).toHaveAttribute("href", "tel:1669");
    await expect(page.getByTestId("help-now-find-helpline")).toBeVisible();
    // Directly under the heading, above the article.
    const y = async (css: string) => (await page.locator(css).boundingBox())!.y;
    expect(await y("h1")).toBeLessThan(await y("[data-testid=help-now-numbers]"));
    expect(await y("[data-testid=help-now-numbers]")).toBeLessThan(await y("[data-content=article]"));
  });
  for (const query of ["", "?country=XX", "?country=%3Cscript%3E", "?country=TH&country=GB"]) {
    test(`/help/get-help-now${query}: no numbers, and the directory`, async ({ page }) => {
      await page.goto(`/help/get-help-now${query}`);
      await expect(page.getByTestId("help-now-call-helpline")).toHaveCount(0);
      await expect(page.getByTestId("help-now-call-emergency")).toHaveCount(0);
      await expect(page.getByTestId("help-now-find-helpline")).toBeVisible();
    });
  }
  test("another Help article doesn't show them", async ({ page }) => {
    await page.goto("/help/backing-up?country=TH");
    await expect(page.getByTestId("help-now-lines")).toHaveCount(0);
    await expect(page.getByTestId("help-now-numbers")).toHaveCount(0);
  });
});

// Onboarding (W0 part 2), signed out, no Supabase env. The account-creating
// and signed-in rows run on the Preview against staging.
test.describe("onboarding (signed out)", () => {
  for (const [path, id] of [["/sign-in", "sign-in-get-help"], ["/forgot-password", "forgot-get-help"]]) {
    test(`${path}: help is there signed out, and it opens the card with the directory`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByTestId(id)).toHaveText("Want to talk to someone?");
      await page.getByTestId(id).click();
      await expect(page.getByTestId("safety-card")).toBeVisible();
      await expect(page.getByTestId("safety-find-helpline")).toBeVisible();
      await page.getByTestId("safety-close").click();
      await expect(page.getByTestId("safety-card")).toHaveCount(0);
    });
  }

  test("/security: a 404 with no update out, in any language, and Home doesn't link to it", async ({ page }) => {
    for (const path of ["/security", "/es/security"]) expect((await page.goto(path))?.status(), path).toBe(404);
    await page.goto("/");
    await expect(page.getByTestId("home-security")).toHaveCount(0);
  });

  test("Create account: who keeps what is right above the box, in small print that still scales", async ({ page }) => {
    await page.goto("/sign-up");
    const notice = page.getByTestId("consent-notice");
    // The one tick's notice keeps the operator first (1.4.4 A1; the controller's identity at the point of consent).
    await expect(notice).toContainText("Moodbow is run by Vitor Carvalho");
    const n = (await notice.boundingBox())!;
    const box = (await page.getByTestId("consent-health").boundingBox())!;
    expect(n.y).toBeLessThan(box.y);
    // Names never hyphenate (UX, 19 Nov), whatever the hyphen rule around them says.
    expect(await notice.locator(".whole-name").allTextContents()).toEqual(["Moodbow", "Vitor Carvalho", "BurrowSoft", "Moodbow"]);
    expect(await notice.locator(".whole-name").evaluateAll((els) => els.map((el) => getComputedStyle(el).hyphens))).toEqual(["manual", "manual", "manual", "manual"]);
    // Help first, as on Consent (UX, 19 Nov): before the form, the notice and the boxes.
    const help = (await page.getByTestId("signup-get-help").boundingBox())!;
    const email = (await page.getByLabel("Email").boundingBox())!;
    expect(help.y).toBeLessThan(email.y);
    // Create account's boxes are 24 px (#350). Consent's now match; Consent needs a signed-in account,
    // so ConsentForm.test checks its size.
    expect(box.width).toBe(24);
    // 0.6875rem: 11px at the default root size, and it follows the root (rem, not px).
    expect(await notice.evaluate((el) => getComputedStyle(el).fontSize)).toBe("11px");
    await page.evaluate(() => (document.documentElement.style.fontSize = "32px"));
    expect(await notice.evaluate((el) => getComputedStyle(el).fontSize)).toBe("22px");
  });

  test("Create account: help is there before anything's agreed, and it opens the card", async ({ page }) => {
    await page.goto("/sign-up");
    await page.getByTestId("signup-get-help").click();
    await expect(page.getByTestId("safety-card")).toBeVisible();
    await expect(page.getByTestId("safety-find-helpline")).toBeVisible();
    await page.getByTestId("safety-close").click();
    await expect(page.getByTestId("safety-card")).toHaveCount(0);
    await expect(page.getByTestId("consent-health")).toBeVisible();
  });

  test("welcome: Next, Skip to slide 3, Get started → Create account", async ({ page }) => {
    await page.goto("/welcome");
    await expect(page.getByTestId("welcome-slide-1")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("A private journal for your days");
    await page.getByTestId("welcome-next").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("See your patterns");
    await page.getByTestId("welcome-skip").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Private, and yours");
    await expect(page.getByText("Your journal is private to your account, and you can delete everything in Me.")).toBeVisible();
    await expect(page.getByTestId("welcome-skip")).toHaveCount(0);
    await expect(page).toHaveURL(/\/welcome\?slide=3$/);
    await page.getByTestId("welcome-start").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your account");
  });

  // Round 3, batch E (S3): help before any account, as the app's pre-account screens have it: a
  // quiet lifebuoy at the top right of every welcome slide, named with the shared help words.
  test("welcome 1–3: the lifebuoy at the top right, named, leading to help; it opens the card", async ({ page }) => {
    for (const slide of [1, 2, 3]) {
      await page.goto(`/welcome?slide=${slide}`);
      const help = page.getByTestId("welcome-help");
      await expect(help, `slide ${slide}`).toHaveAttribute("href", "/help/get-help-now");
      await expect(help).toHaveAttribute("aria-label", "Want to talk to someone?");
      const box = (await help.boundingBox())!;
      const width = page.viewportSize()!.width;
      expect(box.x + box.width, `slide ${slide}: at the right`).toBeGreaterThan(width - 80);
      expect(box.y, `slide ${slide}: at the top`).toBeLessThan(80);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
    }
    await page.getByTestId("welcome-help").click();
    await expect(page.getByTestId("safety-card")).toBeVisible();
    await page.getByTestId("safety-close").click();
    await expect(page.getByTestId("safety-card")).toHaveCount(0);
    await expect(page.getByTestId("welcome-slide-3")).toBeVisible();
  });

  // Round 3, batch E (S3, WCAG 2.5.8): the consent box and a link on its own line are targets of at
  // least 24 × 24 px. The one tick's Terms and Privacy Policy links are inside its sentence: 2.5.8's inline exception.
  test("Create account: every consent control is at least 24 × 24 px", async ({ page }) => {
    await page.goto("/sign-up");
    for (const id of ["consent-read-terms", "consent-read-privacy"]) await expect(page.getByTestId("one-tick-legal").getByTestId(id)).toHaveCount(1);
    const ids = ["consent-health", "consent-read-health"];
    let measured = 0;
    for (const id of ids) {
      const control = page.getByTestId(id);
      if ((await control.count()) === 0) continue;
      const box = (await control.boundingBox())!;
      expect(box.width, `${id} width`).toBeGreaterThanOrEqual(24);
      expect(box.height, `${id} height`).toBeGreaterThanOrEqual(24);
      measured++;
    }
    expect(measured).toBeGreaterThanOrEqual(1);
  });

  // 1.4.4 A1 (decision 269), behind one-tick-live (on in this draft build): one unticked box, Create account always
  // enabled, and the legal line under it for the Terms, the Privacy Policy and 18+. No summary (the notice carries
  // the privacy promise) and no AI box.
  test("Create account (one tick): one unticked box, the button always there, the line under it; without the tick, the error under the box", async ({ page }) => {
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST") posts.push(r.url());
    });
    await page.goto("/sign-up");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your account");
    await expect(page.getByTestId("signup-summary")).toHaveCount(0);
    // No AI box, even with ai-live met (UX, 23 Nov, the AI go-live, as the app): the AI consent is
    // asked only in Me → AI, on its own sheet, where AI is actually available.
    for (const id of ["consent-privacy", "consent-age", "consent-ai"]) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByText("AI reflections and reports (optional)")).toHaveCount(0);
    await expect(page.getByTestId("signup-get-help")).toBeVisible();
    const box = page.getByTestId("consent-health");
    await expect(box).not.toBeChecked();
    await expect(page.getByLabel("Yes, Moodbow can store my journal, including mood and health notes.")).toHaveCount(1);
    const submit = page.getByTestId("signup-submit");
    await expect(submit).toBeEnabled();
    const line = page.getByTestId("one-tick-legal");
    await expect(line).toHaveText("By creating an account, you confirm you're 18 or older and agree to the Terms (opens in a new tab) and the Privacy Policy (opens in a new tab).");
    for (const [id, path] of [["consent-read-terms", /\/terms$/], ["consent-read-privacy", /\/privacy$/]] as const) {
      await expect(line.getByTestId(id)).toHaveAttribute("href", path);
      await expect(line.getByTestId(id)).toHaveAttribute("target", "_blank");
    }
    // The line is under the button.
    expect((await line.boundingBox())!.y).toBeGreaterThan((await submit.boundingBox())!.y);
    // Without the tick: the error under the box, focus on the box, and nothing sent.
    await page.getByLabel("Email").fill("w0@example.invalid");
    await page.getByLabel("Password").fill("secret-123");
    await submit.click();
    const error = page.getByTestId("one-tick-error");
    await expect(error).toHaveText("Tick the box to save your journal. Moodbow can't keep it without your yes.");
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute("aria-invalid", "true");
    expect((await error.boundingBox())!.y).toBeGreaterThan((await box.boundingBox())!.y);
    expect(posts).toEqual([]);
    await box.check();
    await expect(error).toHaveCount(0);
    await expect(page.getByRole("contentinfo").locator('a[href$="/consumer-health-data"]'), "sign-up has the health data link").toBeVisible();
  });

  // Decision 73: the whole way to an account works before JavaScript loads
  // (or without it): real links and native forms, server-rendered steps.
  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("welcome → Create account, and the form answers", async ({ page }) => {
      await page.goto("/welcome");
      await page.getByTestId("welcome-next").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("See your patterns");
      await page.getByTestId("welcome-back").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("A private journal for your days");
      await page.getByTestId("welcome-skip").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Private, and yours");
      await page.getByTestId("welcome-start").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your account");
      // Create account is enabled without JS: the server checks the tick.
      await expect(page.getByTestId("signup-submit")).toBeEnabled();

      // A native POST: the server answers with the page (here: no Supabase,
      // so it fails closed with the validation message first).
      await page.getByLabel("Email").fill("nope");
      await page.getByLabel("Password").fill("secret-123");
      const [response] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByTestId("signup-submit").click()]);
      expect(response.status()).toBeLessThan(500);
      await expect(page.getByTestId("signup-error")).toHaveText("Enter a valid email");
      // A valid email and password, but no tick: the server refuses (the browser didn't stop it), under the box.
      await page.getByLabel("Email").fill("w0@example.invalid");
      await page.getByLabel("Password").fill("secret-123");
      await page.getByTestId("signup-submit").click();
      await expect(page.getByTestId("one-tick-error")).toHaveText("Tick the box to save your journal. Moodbow can't keep it without your yes.");
      await expect(page.getByTestId("signup-error")).toHaveCount(0);
      // Ticked: past the consent (the button agrees to the rest); with no Supabase here it fails closed.
      await page.getByLabel("Password").fill("secret-123");
      await page.getByTestId("consent-health").check();
      await page.getByTestId("signup-submit").click();
      await expect(page.getByTestId("signup-error")).toHaveText("Something went wrong. Please try again.");
      await expect(page.getByTestId("one-tick-error")).toHaveCount(0);
    });

    test("sign-in: a native POST, and the server answers (then fails closed)", async ({ page }) => {
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill("not-an-email");
      await page.getByLabel("Password").fill("whatever-123");
      const [first] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByRole("button", { name: "Sign in" }).click()]);
      expect(first.status()).toBeLessThan(500);
      await expect(page.getByTestId("signin-error")).toHaveText("Enter a valid email");
      // The typed email comes back in the server-rendered form.
      await expect(page.getByLabel("Email")).toHaveValue("not-an-email");
      await page.getByLabel("Email").fill("w0@example.invalid");
      await page.getByLabel("Password").fill("whatever-123");
      const [second] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByRole("button", { name: "Sign in" }).click()]);
      expect(second.status()).toBeLessThan(500);
      await expect(page.getByTestId("signin-error")).toHaveText("Something went wrong. Please try again.");
    });
  });

  test("Consent signed out → Create account (its boxes are there now)", async ({ page }) => {
    await page.goto("/consent");
    await expect(page).toHaveURL(/\/sign-up$/);
  });

  test("sign-up validation, then fail closed without Supabase", async ({ page }) => {
    await page.goto("/sign-up");
    await page.getByTestId("consent-health").check();
    // Decision 216: live since anon-start-live (0.9.4).
    await expect(page.getByTestId("auth-started-in-app")).toHaveText("Started in the app? Back up your journal there first, then sign in here with that email.");
    await page.getByLabel("Email").fill("nope");
    await page.getByLabel("Password").fill("secret-123");
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-error")).toHaveText("Enter a valid email");
    await page.getByLabel("Email").fill("w0@example.invalid");
    await page.getByLabel("Password").fill("short");
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-error")).toHaveText("Use at least 8 characters");
    await page.getByLabel("Password").fill("secret-123");
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-error")).toHaveText("Something went wrong. Please try again.");
  });

  test("sign-in links to Create account; setup needs a session", async ({ page }) => {
    await page.goto("/sign-in");
    // Decision 216: live since anon-start-live (0.9.4).
    await expect(page.getByTestId("auth-started-in-app")).toHaveText("Started in the app? Back up your journal there first, then sign in here with that email.");
    await page.getByTestId("signin-to-signup").click();
    await expect(page).toHaveURL(/\/sign-up$/);
    await page.goto("/setup");
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test("sign-in shows the notice for why the session ended (decisions 68 + 70)", async ({ page }) => {
  await page.goto("/sign-in?signed_out=account");
  await expect(page.getByTestId("signed-out-notice")).toHaveText("You've been signed out. If you deleted your account, everything in it is gone.");
  await page.goto("/sign-in?signed_out=session");
  await expect(page.getByTestId("signed-out-notice")).toHaveText("You've been signed out. Please sign in again.");
  await page.goto("/sign-in");
  await expect(page.getByTestId("signed-out-notice")).toHaveCount(0);
});

// A text link on its own line is at least 24 px tall (WCAG 2.5.8; UX, 20 Nov: the Web Tester measured 23 px at 100 %).
// Me's links use the same class (lib/ui/linkTargets.test.ts); they need a session.
test("standalone text links are at least 24 px tall at the normal size", async ({ page }) => {
  for (const [path, testId] of [
    ["/support", "support-account-deletion"],
    ["/sign-up", "signup-to-signin"],
    ["/help/getting-started", "help-back"],
  ] as const) {
    await page.goto(path);
    const height = await page.getByTestId(testId).evaluate((el) => el.getBoundingClientRect().height);
    expect(height, path).toBeGreaterThanOrEqual(24);
  }
});
