// @vitest-environment node
import { describe, expect, it } from "vitest";
import contract from "../../../content/contracts/search-fold.json";
import { searchTerm, snippet } from "./search";
import { findFolded, foldForSearch } from "./searchFold";

describe("searchTerm", () => {
  it("trimmed, at least 2 characters", () => {
    expect(searchTerm("  walk ")).toBe("walk");
    expect(searchTerm("a")).toBeNull();
    expect(searchTerm("   ")).toBeNull();
    expect(searchTerm(42)).toBeNull();
  });

  it("over 100 characters: cut to the first 100 and searched, as the server does (L2)", () => {
    expect(searchTerm("x".repeat(100))).toBe("x".repeat(100));
    expect(searchTerm("x".repeat(101))).toBe("x".repeat(100));
    expect(searchTerm(`  ${"walk ".repeat(30)}`)).toBe("walk ".repeat(20));
  });

  it("characters are code points: an emoji at the cut stays whole, and counts once toward the minimum", () => {
    const q = searchTerm(`${"x".repeat(99)}😀😀`)!;
    expect([...q]).toHaveLength(100);
    expect(q.endsWith("😀")).toBe(true);
    expect(searchTerm("😀")).toBeNull();
    expect(searchTerm("😀😀")).toBe("😀😀");
  });
});

describe("snippet: one line around the first match", () => {
  it("the match as written, case-insensitive; cut at word boundaries with …", () => {
    const body = "It was a slow Sunday morning, so after breakfast we went for a long walk by the river and then had tea at the little cafe near the bridge before the rain started.";
    const s = snippet(body, "RIVER")!;
    expect(s.match).toBe("river");
    expect(s.before.startsWith("…")).toBe(true);
    expect(s.after.endsWith("…")).toBe(true);
    expect(`${s.before}${s.match}${s.after}`.replace(/…/g, "")).toContain("walk by the river and then");
  });

  it("short text: no ellipses; line breaks become spaces", () => {
    expect(snippet("A quiet\nwalk.", "walk")).toEqual({ before: "A quiet ", match: "walk", after: "." });
  });

  it("Thai matches as typed", () => {
    expect(snippet("วันนี้ไปเดินเล่น", "เดิน")).toEqual({ before: "วันนี้ไป", match: "เดิน", after: "เล่น" });
  });

  it("no match: null", () => {
    expect(snippet("Nothing here", "walk")).toBeNull();
  });

  it("accents and case don't matter; the bold is the text as written", () => {
    expect(snippet("Un café avec Léa", "cafe")).toEqual({ before: "Un ", match: "café", after: " avec Léa" });
    // A decomposed é (e + combining mark): the mark stays with its letter.
    expect(snippet("Un café ici", "cafe")).toEqual({ before: "Un ", match: "café", after: " ici" });
    // One letter folding to two: the whole letter is bold, never half of it.
    expect(snippet("Le cœur léger", "coeur")).toEqual({ before: "Le ", match: "cœur", after: " léger" });
  });
});

// content/contracts/search-fold.json: the same cases hold on the server
// (supabase/tests/search_fold.sql), in the app and here.
describe("the contract's search-fold cases", () => {
  for (const c of contract.cases as { q: string; body: string; match: boolean; bold?: string }[]) {
    it(`"${c.q}" in "${c.body}": ${c.match ? `bold "${c.bold}"` : "no match"}`, () => {
      const found = findFolded(c.body, c.q);
      if (!c.match) return expect(found).toBeNull();
      expect(found).not.toBeNull();
      expect(c.body.slice(found![0], found![1])).toBe(c.bold);
      expect(snippet(c.body, c.q)?.match).toBe(c.bold);
    });
  }
});

// Vietnamese (app #356): every precomposed letter in U+1EA0–U+1EF9 (both cases; the table has the lower-case ones and
// the fold lower-cases first) folds to its base letter, as do ơ, ư and đ, which have no NFD form with a base.
describe("Vietnamese letters fold to their base letter", () => {
  const fold = (ch: string) => foldForSearch(ch).text;
  it("U+1EA0–U+1EF9, each to its NFD base", () => {
    for (let cp = 0x1ea0; cp <= 0x1ef9; cp++) {
      const ch = String.fromCodePoint(cp);
      expect(fold(ch), `U+${cp.toString(16).toUpperCase()}`).toBe(ch.normalize("NFD")[0].toLowerCase());
    }
  });
  it("ơ, ư and đ, in both cases", () => {
    expect(["ơ", "Ơ", "ư", "Ư", "đ", "Đ"].map(fold)).toEqual(["o", "o", "u", "u", "d", "d"]);
  });
});
