// @vitest-environment node
import { describe, expect, it } from "vitest";
import { flagsCrisis, type CrisisKeywords } from "./crisis";

// The word check on an entry that has bold and italics in it, with a made-up list.
const LIST: CrisisKeywords = {
  version: 1,
  languages: {
    en: { match: "word", phrases: ["green lamp post"], stems: ["zorblat"] },
    // Matched anywhere, as in writing without spaces between its words.
    th: { match: "substring", phrases: ["\u0e01\u0e02\u0e04"] },
  },
};

describe("flagsCrisis: a text with marks", () => {
  it.each(["a green lamp post", "a **green** lamp post", "a *green lamp* post", "**A green lamp post**", "- green ***lamp*** post", "the ***zorblat***"])("%s", (text) => {
    expect(flagsCrisis(text, LIST)).toBe(true);
  });

  it("a mark in the middle of a phrase without spaces hides nothing", () => {
    expect(flagsCrisis("\u0e01**\u0e02**\u0e04", LIST)).toBe(true);
    expect(flagsCrisis("\u0e01*\u0e02\u0e04*", LIST)).toBe(true);
  });

  it("stars that are no marks are read as before, and nothing is found that isn't there", () => {
    expect(flagsCrisis("green * lamp * post", LIST)).toBe(true);
    expect(flagsCrisis("a **green** and *yellow* lamp post", LIST)).toBe(false);
    expect(flagsCrisis("", LIST)).toBe(false);
    expect(flagsCrisis("**x**", null)).toBe(false);
  });
});
