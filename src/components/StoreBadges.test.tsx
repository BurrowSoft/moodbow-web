import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALL_LOCALES } from "@/i18n/routing";
import { BADGE_LOCALES, GOOGLE_ART, GOOGLE_PNG, googlePlayBadge, googleSize, StoreBadges } from "./StoreBadges";

afterEach(cleanup);

// Google Play's official badge (UX & PM, 17 Nov; the Web Tester's #355 row): the art unmodified, in the
// page's language, 40 px high to the eye, with its clear space.
const PUBLIC = join(__dirname, "..", "..", "public");
const file = (src: string) => readFileSync(join(PUBLIC, src));
const LABEL = "Get it on Google Play";

// The downloads, byte for byte (Google Play's badge page). The crops in GOOGLE_ART were measured
// from these files' alpha: a changed file fails here first, so its crop is measured again.
const SHA256: Record<string, string> = {
  "google-play-de.png": "6760aac0db8d24da21f4fd803a06c6ef26c8849e0bd623420973a5666fd3a4c4",
  "google-play-en.png": "f72611e2df8e88204009fd896d05d5e8e83c77009c63943bbffa169559934849",
  "google-play-es.png": "de3f8a494fd6d672e53a700d081e5a2fe37bb480d6848610a1e6c8beb5ba4724",
  "google-play-fr.png": "57d0e69e021d5d08f1fcacfc44e6dd3c79f5d74627bfbc0f696a88f03fb06c4a",
  "google-play-it.png": "d2b0cbfe2924e82a023c7760a872c5a388c7335c76df907f3ea35cd5423ff94d",
  "google-play-pt-br.png": "e1ad5e03f636d94b05448c1f156e39b012b9e1d772b730d9e27d066695531a6b",
  "google-play-th.png": "343da9651d3c9fbfc7fb3a0ff82de9d0c1dd6535b31879cfabd1d35cd182dafd",
  "google-play-vi.png": "a7732bfcdbf65145d30cd5edc50ebcb7e5d57ab04a16fc25a32d7dd802ac8db0",
  "google-play-id.png": "ba1ecee1a911f961527348a7dabd3a12a7cf2c2802c9898ba41fc77608c570dd",
};

describe("StoreBadges", () => {
  it("the badge in the page's language, linking to the listing, named with the badge's own words", () => {
    render(<StoreBadges locale="th" label={LABEL} testId="home" />);
    const play = screen.getByTestId("home-store-play");
    expect(play.getAttribute("href")).toMatch(/^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.burrowsoft\.moodbow/);
    expect(play.querySelector("img")).toHaveAttribute("src", "/badges/google-play-th.png");
    expect(play.querySelector("img")).toHaveAttribute("alt", LABEL);
    // Counted as taps by name only (specs/analytics.md).
    expect(play).toHaveAttribute("data-count", "cta_store_play");
    expect(screen.getByTestId("home-badges").querySelectorAll("a")).toHaveLength(1);
  });

  it.each([...BADGE_LOCALES])("%s: the visible badge is 40 px, with 10 px clear space on every side", (locale) => {
    const art = GOOGLE_ART[locale];
    const size = googleSize(locale);
    const scale = size.height / GOOGLE_PNG.height;
    const visible = (art.bottom - art.top + 1) * scale;
    expect(visible).toBeGreaterThan(39.5);
    expect(visible).toBeLessThanOrEqual(40.5);
    // Clear space = the PNG's own transparent margin, scaled, plus the link's padding.
    const space = {
      top: art.top * scale + size.padY,
      bottom: (GOOGLE_PNG.height - 1 - art.bottom) * scale + size.padY,
      left: art.left * scale + size.padX,
      right: (GOOGLE_PNG.width - 1 - art.right) * scale + size.padX,
    };
    for (const [side, px] of Object.entries(space)) expect(px, side).toBeGreaterThanOrEqual(9.5);
    render(<StoreBadges locale={locale} label={LABEL} testId="home" />);
    const play = screen.getByTestId("home-store-play");
    expect(play.querySelector("img")).toHaveAttribute("height", String(size.height));
    if (size.padX) expect(play.className).toContain(`px-[${size.padX}px]`);
    if (size.padY) expect(play.className).toContain(`py-[${size.padY}px]`);
  });

  it("art for every language the site has, Google's own files byte for byte", () => {
    // Every language, offered or still a draft, has its own art (vi and id added 7 Dec, UX): none falls back to English.
    expect([...BADGE_LOCALES].sort()).toEqual([...ALL_LOCALES].sort());
    for (const locale of ALL_LOCALES) expect(googlePlayBadge(locale), locale).toBe(`/badges/google-play-${locale}.png`);
    for (const locale of BADGE_LOCALES) {
      const png = file(googlePlayBadge(locale));
      const name = googlePlayBadge(locale).split("/").pop()!;
      expect(createHash("sha256").update(png).digest("hex"), name).toBe(SHA256[name]);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], locale).toEqual([GOOGLE_PNG.width, GOOGLE_PNG.height]);
    }
  });
});

// WCAG 2.5.3 (the Web Tester + UX): the link's name holds the words printed on the badge.
describe("the badge's name in each language (home.storeBadgePlay)", () => {
  const printed: Record<string, string> = {
    en: "Get it on Google Play",
    fr: "Disponible sur Google Play",
    es: "Disponible en Google Play",
    "pt-br": "Disponível no Google Play",
    de: "Jetzt bei Google Play",
    it: "Disponibile su Google Play",
    th: "ดาวน์โหลดที่ Google Play",
    // Google's art prints its first words in capitals ("TẢI TRÊN", "DAPATKAN DI"), as fr's "DISPONIBLE SUR".
    vi: "Tải trên Google Play",
    id: "Dapatkan di Google Play",
  };
  it.each(Object.entries(printed))("%s", async (locale, play) => {
    const messages = (await import(`@/messages/${locale}.json`)).default as { home: Record<string, string> };
    expect(messages.home.storeBadgePlay).toBe(play);
  });
});
