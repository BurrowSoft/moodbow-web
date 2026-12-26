import fs from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { STEP_HEX } from "@/lib/journal/valueColours";

// The home page's two lives (launch readiness, UX): before and after the web
// journal and AI go live. The conditions are mocked; the e2e smoke covers
// today's build in a real browser.
let met: string[] = [];
vi.mock("@/lib/conditions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/conditions")>()),
  conditionMet: (id: string) => met.includes(id),
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async (ns: keyof typeof messages) => (key: string) => (messages[ns] as Record<string, string>)[key],
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/Logo", () => ({ Logo: () => null }));
const { default: HomePage } = await import("./page");
afterEach(cleanup);

const h = messages.home;
const renderHome = async () => render(await HomePage({ params: Promise.resolve({ locale: "en" }) } as PageProps<"/[locale]">));

describe("Home page", () => {
  it("before launch: Coming soon and Get notified; no AI claim; text-only store line", async () => {
    met = [];
    await renderHome();
    expect(screen.getByTestId("home-coming-soon")).toHaveTextContent(h.comingSoon);
    expect(screen.getByTestId("home-notify")).toHaveAttribute("href", expect.stringMatching(/^mailto:/));
    expect(screen.queryByTestId("home-start")).toBeNull();
    expect(screen.getByTestId("home-feature-write")).toHaveTextContent(h.featureWriteNoAiTitle);
    expect(screen.getByTestId("home-stores").querySelector("a")).toBeNull();
  });

  it("JSON-LD (launch SEO): none before launch; with the web journal live, a free SoftwareApplication naming only Web", async () => {
    met = [];
    await renderHome();
    expect(screen.queryByTestId("home-jsonld")).toBeNull();
    cleanup();
    met = ["web-journal-live"];
    await renderHome();
    const ld = JSON.parse(screen.getByTestId("home-jsonld").textContent ?? "");
    expect(ld).toMatchObject({ "@type": "SoftwareApplication", name: "Moodbow", operatingSystem: "Web", offers: { price: "0" } });
    expect(screen.getByTestId("home-jsonld")).toHaveAttribute("type", "application/ld+json");
  });

  it("store line (decision 185): Play live alone gives its link and the App Store's coming soon", async () => {
    met = ["play-live"];
    await renderHome();
    const stores = screen.getByTestId("home-stores");
    expect(stores).toHaveTextContent(h.storeGetApp);
    expect(screen.getByTestId("home-store-play")).toHaveAttribute("href", "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow");
    expect(screen.getByTestId("home-store-play")).toHaveTextContent(h.storeGooglePlay);
    expect(stores).toHaveTextContent(h.storeSoonAppStore);
    expect(stores).not.toHaveTextContent(h.storeSoon);
  });

  // The id is set now (iPhone 1.4.6 live, 12 Dec 2026), so appstore-live gives the real listing; the
  // no-dead-link guard (appstore-live met without an id) lives in lib/stores.test.ts.
  it("store line: appstore-live gives the App Store listing, no country in the link", async () => {
    met = ["appstore-live"];
    await renderHome();
    expect(screen.getByTestId("home-store-appstore")).toHaveAttribute("href", "https://apps.apple.com/app/id6824469255");
  });

  it("once the web journal is live: Start your journal and I already have an account; no Coming soon", async () => {
    met = ["web-journal-live"];
    await renderHome();
    expect(screen.queryByTestId("home-coming-soon")).toBeNull();
    expect(screen.queryByTestId("home-notify")).toBeNull();
    // Start goes straight to Create account (1.3 §6).
    expect(screen.getByTestId("home-start")).toHaveAttribute("href", "/sign-up");
    expect(screen.getByTestId("home-start")).toHaveTextContent(h.start);
    expect(screen.getByTestId("home-sign-in")).toHaveAttribute("href", "/sign-in");
  });

  it("decision 274: Free to journal. No ads, ever., under the buttons, only where you can start", async () => {
    // Coming soon (nothing live): no line.
    met = [];
    await renderHome();
    expect(screen.queryByTestId("home-free")).toBeNull();
    // The web journal live, or only a store: the line, after the buttons and before the store line.
    for (const live of [["web-journal-live"], ["play-live"]]) {
      cleanup();
      met = live;
      await renderHome();
      const free = screen.getByTestId("home-free");
      expect(free).toHaveTextContent("Free to journal. No ads, ever.");
      expect(free.className).toContain("text-muted");
      // Balanced lines: no last word alone (vi at 390 px / 200 %, the #472 row).
      expect(free.className.split(/\s+/)).toContain("text-balance");
      const before = screen.queryByTestId("home-sign-in") ?? screen.getByTestId("home-notify");
      expect(before.compareDocumentPosition(free) & Node.DOCUMENT_POSITION_FOLLOWING, live.join()).toBeTruthy();
      expect(free.compareDocumentPosition(screen.getByTestId("home-stores")) & Node.DOCUMENT_POSITION_FOLLOWING, live.join()).toBeTruthy();
    }
  });

  it("never next to a Plus price: the page shows no price at all (store rule, decision 274)", async () => {
    met = ["web-journal-live", "ai-live", "play-live", "appstore-live"];
    await renderHome();
    expect(screen.getByTestId("home-free")).toBeTruthy();
    // The visible page, without the JSON-LD block (its price 0 is the app's, for search engines).
    const shown = [...document.body.querySelectorAll("*:not(script)")].map((e) => [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("")).join(" ");
    expect(shown).not.toMatch(/[€$£¥฿₫₹]|US\$|R\$|Rp\s?\d|\d+[.,]\d{2}\b/);
    const plus = messages.plus as Record<string, string>;
    for (const key of ["priceYear", "offerPriceLine", "trialIncluded", "thenPriceYear", "renews"]) {
      const fixed = plus[key].split(/\{\w+\}/).map((s) => s.trim()).filter((s) => s.length > 3);
      for (const part of fixed) expect(shown, key).not.toContain(part);
    }
  });

  it("once AI is live: Write it. Moodbow writes back.", async () => {
    met = ["web-journal-live", "ai-live"];
    await renderHome();
    expect(screen.getByTestId("home-feature-write")).toHaveTextContent(h.featureWriteTitle);
    expect(screen.getByTestId("home-feature-write")).toHaveTextContent(h.featureWriteBody);
  });

  // Moodbow 2.0 (UX, 14 Dec): one muted line under the store badges, only with app-bo-two and ai-live both met
  // (and so only where the badges show); either one off, the page as before.
  it("2.0: New in the app under the store badges, only with app-bo-two and ai-live", async () => {
    const launched = ["web-journal-live", "play-live", "appstore-live"];
    for (const [ids, shown] of [
      [[...launched, "app-bo-two", "ai-live"], true],
      [[...launched, "ai-live"], false],
      [[...launched, "app-bo-two"], false],
      [["app-bo-two", "ai-live"], false], // coming soon: no badges, so no line
    ] as const) {
      met = [...ids];
      await renderHome();
      const line = screen.queryByTestId("home-new-bo2");
      if (shown) {
        expect(line, ids.join()).toHaveTextContent(h.newBo2);
        expect(screen.getByTestId("home-stores").contains(line), "under the badges").toBe(true);
        expect(line!.className.split(/\s+/)).toContain("text-muted");
      } else expect(line, ids.join()).toBeNull();
      cleanup();
    }
  });

  // Moodbow 2.3: the same line, on the same gates, names your pet's Room once app-pet-room is met.
  it("2.3: the line names your pet's Room once app-pet-room is met, in place of 2.0's words", async () => {
    const shown = ["web-journal-live", "play-live", "appstore-live", "app-bo-two", "ai-live"];
    met = [...shown, "app-pet-room"];
    await renderHome();
    const line = screen.getByTestId("home-new-bo2");
    expect(line).toHaveTextContent(h.newRoom);
    expect(line).not.toHaveTextContent(h.newBo2);
    expect(screen.getByTestId("home-stores").contains(line), "under the badges").toBe(true);
    // AI off, or 2.0 not out: no line, the Room or not.
    for (const off of ["app-bo-two", "ai-live"]) {
      cleanup();
      met = [...shown.filter((id) => id !== off), "app-pet-room"];
      await renderHome();
      expect(screen.queryByTestId("home-new-bo2"), off).toBeNull();
    }
  });

  // Meet Bo (UX, 14 Dec): on the same gates as 2.0's line, between the hero and the feature blocks.
  it("Meet Bo: only with 2.0's line, after the hero and before the features", async () => {
    const launched = ["web-journal-live", "play-live", "appstore-live"];
    for (const [ids, shown] of [
      [[...launched, "app-bo-two", "ai-live"], true],
      [[...launched, "ai-live"], false],
      [[...launched, "app-bo-two"], false],
      [["app-bo-two", "ai-live"], false],
    ] as const) {
      met = [...ids];
      await renderHome();
      const section = screen.queryByTestId("home-meet-bo");
      if (shown) {
        expect(section, ids.join()).not.toBeNull();
        const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        expect(follows(screen.getByTestId("home-new-bo2"), section!), "after the hero").toBe(true);
        expect(follows(section!, screen.getByTestId("home-feature-checkIn")), "before the features").toBe(true);
      } else expect(section, ids.join()).toBeNull();
      cleanup();
    }
  });

  it("Meet Bo: the title, the body, Bo named, and 14 pets as decorative pictures with their names as text", async () => {
    met = ["web-journal-live", "play-live", "appstore-live", "app-bo-two", "ai-live"];
    await renderHome();
    expect(screen.getByRole("heading", { level: 2, name: h.meetBoTitle })).toBeVisible();
    expect(screen.getByTestId("home-meet-bo")).toHaveTextContent(h.meetBoBody);
    expect(screen.getByRole("img", { name: h.meetBoAlt })).toBe(screen.getByTestId("meet-bo-figure"));
    const pets = screen.getByTestId("home-meet-bo-pets");
    const names = ["Mochi", "Fen", "Miso", "Tama", "Kuma", "Biscuit", "Momo", "Pico", "Truffle", "Sage", "Pip", "Sprout", "Lumi", "Arco"];
    expect([...pets.querySelectorAll("li")].map((li) => li.textContent)).toEqual(names);
    const imgs = [...pets.querySelectorAll("img")];
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(names.map((n) => `/pets/${n.toLowerCase()}.svg`));
    for (const img of imgs) {
      expect(img).toHaveAttribute("alt", "");
      expect(img).toHaveAttribute("width", "56");
      expect(img).toHaveAttribute("height", "56");
    }
    for (const span of pets.querySelectorAll("span")) expect(span).toHaveAttribute("translate", "no");
  });

  it("Meet Bo with 2.2 out (app-two-two): the 26 pets, the 12 new ones after the 14, and the body that counts them", async () => {
    met = ["web-journal-live", "play-live", "appstore-live", "app-bo-two", "ai-live", "app-two-two"];
    await renderHome();
    const section = screen.getByTestId("home-meet-bo");
    expect(section).toHaveTextContent(h.meetBoBodyTwoTwo);
    expect(section).not.toHaveTextContent(h.meetBoBody);
    // 27 pets in all, Bo included, in every language: never "26 more" or the older 14.
    for (const file of fs.readdirSync("src/messages").filter((f) => f.endsWith(".json"))) {
      const body: string = JSON.parse(fs.readFileSync(`src/messages/${file}`, "utf8")).home.meetBoBodyTwoTwo;
      expect(body, file).toMatch(/\b27\b/);
      expect(body, file).not.toMatch(/26|14/);
    }
    const names = ["Mochi", "Fen", "Miso", "Tama", "Kuma", "Biscuit", "Momo", "Pico", "Truffle", "Sage", "Pip", "Sprout", "Lumi", "Arco", "Yuzu", "Wisp", "Sunny", "Tsuki", "Hazel", "Otto", "Kiki", "Rosie", "Juni", "Suki", "Mango", "Hachi"];
    const pets = screen.getByTestId("home-meet-bo-pets");
    expect([...pets.querySelectorAll("li")].map((li) => li.textContent)).toEqual(names);
    expect([...pets.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(names.map((n) => `/pets/${n.toLowerCase()}.svg`));
    for (const n of names) {
      const svg = fs.readFileSync(`public/pets/${n.toLowerCase()}.svg`, "utf8");
      // Still, decorative, glow off, and a square box, like the 14.
      expect(svg, n).not.toMatch(/<(animate|animateTransform|animateMotion|set)\b|role="img"|aria-label=/);
      expect(svg, n).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="-?[\d.]+ -?[\d.]+ ([\d.]+) \1" width="100%" height="100%" aria-hidden="true" style="display: block">/);
    }
    expect(fs.readFileSync("public/pets/sunny.svg", "utf8") + messages.home.meetBoBodyTwoTwo).not.toMatch(/smiley/i);
    // Sunny is adapted from Noto Emoji: its notice, the upstream Apache 2.0 notice and the full licence travel
    // with the file, in one comment right after the opening tag (licence notice v1, the same words as the app's).
    const sunny = fs.readFileSync("public/pets/sunny.svg", "utf8").replace(/\r\n/g, "\n");
    expect(sunny).toMatch(/^<svg [^>]*><!--\nSunny is adapted from Noto Emoji by Google\.\nModified by BurrowSoft, 2026: colours, mood set and layout changed for Moodbow\.\n\nCopyright 2013 Google, Inc\. All Rights Reserved\.\n/);
    expect(sunny).toContain("Licensed under the Apache License, Version 2.0");
    expect(sunny).toContain("END OF TERMS AND CONDITIONS");
    expect(sunny.match(/<!--/g)).toHaveLength(1);
  });

  it("Meet Bo: still on Good without the motion styles, with its glow in the one palette", async () => {
    met = ["web-journal-live", "play-live", "appstore-live", "app-bo-two", "ai-live"];
    await renderHome();
    const bo = screen.getByTestId("meet-bo-figure");
    expect(bo).toHaveAttribute("width", "160");
    expect(bo).toHaveAttribute("height", "176");
    const glows = [...bo.querySelectorAll("[data-mood-step]")];
    expect(glows.map((g) => g.getAttribute("fill"))).toEqual([STEP_HEX[3], STEP_HEX[2], STEP_HEX[1], STEP_HEX[0], STEP_HEX[4]]);
    expect(glows.map((g) => g.getAttribute("opacity"))).toEqual(["1", "0", "0", "0", "0"]);
    // Good's layers show and every other mood's are hidden, from the attributes alone.
    const shown = (cls: string) => [...bo.querySelectorAll(`.${cls}`)].map((e) => e.getAttribute("opacity"));
    expect(shown("mb-s0")).toEqual(["1", "1"]);
    for (const cls of ["mb-s1", "mb-s2", "mb-s3", "mb-s4", "mb-low"]) expect(shown(cls).every((o) => o === "0"), cls).toBe(true);
    expect(shown("mb-not-great")).toEqual(["1", "1"]);
    expect(shown("mb-cheek")).toEqual(["0.65"]);
  });

  it("the arc: one Sunrise band per day, decorative", async () => {
    met = [];
    await renderHome();
    const arc = screen.getByTestId("moodbow-arc");
    expect(arc).toHaveAttribute("aria-hidden", "true");
    expect(arc.querySelectorAll("path.arc-band").length).toBeGreaterThan(10);
  });
});
