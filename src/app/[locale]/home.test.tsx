import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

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

  it("the arc: one Sunrise band per day, decorative", async () => {
    met = [];
    await renderHome();
    const arc = screen.getByTestId("moodbow-arc");
    expect(arc).toHaveAttribute("aria-hidden", "true");
    expect(arc.querySelectorAll("path.arc-band").length).toBeGreaterThan(10);
  });
});
