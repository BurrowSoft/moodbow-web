import { describe, expect, it } from "vitest";
import en from "./en.json";

// Decision 274's line ships only when every language has its own (UX, 8 Dec): the copy comes through
// the language gate with the 1.4.6 store listings, never machine-filled, and no language shows the
// English. Until then the other files hold the English as a placeholder and this fails on purpose.
const OTHERS = ["es", "fr", "de", "pt-br", "it", "th", "vi", "id"] as const;

describe("home.freeNoAds", () => {
  it("is the approved English", () => {
    expect(en.home.freeNoAds).toBe("Free to journal. No ads, ever.");
  });
  it.each(OTHERS)("%s has its own text, not the English", async (l) => {
    const m = (await import(`./${l}.json`)).default as { home: { freeNoAds: string } };
    expect(m.home.freeNoAds.trim().length).toBeGreaterThan(0);
    expect(m.home.freeNoAds).not.toBe(en.home.freeNoAds);
  });
});
