// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blocksOf, hasMarks, MARK_LETTERS, oneLineEnd, placeInSaved, previewOfMarks, readMarks, withoutMarks, wordsOf } from "./textMarks";

type Piece = { t: string; b?: boolean; i?: boolean };
type Case = { name: string; raw: string; plain: string; lines: { kind: string; number?: string; pieces: Piece[] }[]; preview240: string };
const contract = JSON.parse(readFileSync(join(process.cwd(), "content", "contracts", "text-marks.json"), "utf8")) as { version: number; rules: { letter: string }; cases: Case[] };
const cut = (s: string) => [...s].slice(0, 240).join("");

describe("an entry's marks, against the contract", () => {
  it("has the cases it had when this was written", () => {
    expect(contract.version).toBe(1);
    expect(contract.cases.length).toBeGreaterThanOrEqual(95);
  });

  it("knows the contract's letters, and no others", () => {
    const listed = [...contract.rules.letter.matchAll(/U\+([0-9A-F]{4})(?:-U\+([0-9A-F]{4}))?/g)].map((m) => [parseInt(m[1], 16), parseInt(m[2] ?? m[1], 16)]);
    expect(contract.rules.letter).toContain("[0-9A-Za-zU+");
    expect(MARK_LETTERS).toEqual([[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a], ...listed]);
  });

  it.each(contract.cases.map((c) => [c.name, c] as const))("reads: %s", (_, c) => {
    const lines = readMarks(c.raw).map((l) => ({ kind: l.kind, number: l.kind === "number" ? l.opening.slice(0, -2) : undefined, pieces: l.pieces }));
    expect(lines).toEqual(c.lines.map((l) => ({ kind: l.kind, number: l.number, pieces: l.pieces.map((p) => ({ text: p.t, bold: p.b === true, italic: p.i === true })) })));
    expect(withoutMarks(c.raw)).toBe(c.plain);
    expect(cut(previewOfMarks(c.raw))).toBe(c.preview240);
    expect(hasMarks(c.raw)).toBe(c.raw !== c.plain);
  });

  it.each(contract.cases.map((c) => [c.name, c] as const))("draws all of its text, and finds every place in it: %s", (_, c) => {
    const blocks = blocksOf(c.raw);
    const drawn = c.lines.some((l) => l.kind !== "text" || l.pieces.some((p) => p.b || p.i));
    expect(blocks !== null).toBe(drawn);
    if (blocks) expect(blocks.map((b) => b.opening + b.pieces.map((p) => p.text).join("")).join("")).toBe(c.plain);
    // A place's letter in the text without marks is the letter in the saved text, and no place goes back.
    let before = 0;
    for (let at = 0; at <= c.plain.length; at++) {
      const place = placeInSaved(c.raw, at);
      expect(place).toBeGreaterThanOrEqual(before);
      if (at < c.plain.length) expect(c.raw[place]).toBe(c.plain[at]);
      else expect(withoutMarks(c.raw.slice(place))).toBe("");
      before = place;
    }
  });
});

describe("what an entry shows", () => {
  const listed = "**Today**\nBread *and* milk\n\n- one\n- **two** words\n2. three\nafter it";

  it("keeps ordinary lines together, and each list line by itself", () => {
    expect(blocksOf(listed)!.map((b) => [b.opening, b.pieces.map((p) => p.text).join("")])).toEqual([
      ["", "Today\nBread and milk\n\n"],
      ["- ", "one\n"],
      ["- ", "two words\n"],
      ["2. ", "three\n"],
      ["", "after it"],
    ]);
  });

  it("has nothing to draw in a text without marks or lists", () => {
    expect(blocksOf("Just words.\n\n2 * 3 * 4, - and 1. in the middle\n-no list\n- ")).toBeNull();
  });

  it("counts every kind of line end as one letter", () => {
    expect(oneLineEnd("a\r\nb\rc\nd\r\r\ne")).toBe("a\nb\nc\nd\n\ne");
  });

  it("puts a click beside a mark inside the word it looks at", () => {
    // "Today" begins after its two stars, and ends in front of the line break.
    expect(placeInSaved(listed, 0)).toBe(2);
    expect(placeInSaved(listed, 5)).toBe(9);
    expect(placeInSaved(listed, 6)).toBe(10);
    expect(listed.slice(placeInSaved(listed, "Today\nBread and milk\n\n- one\n- two ".length))).toBe("words\n2. three\nafter it");
    expect(placeInSaved(listed, 10_000)).toBe(listed.length);
    // Without marks every place is itself.
    expect(placeInSaved("a\nb * c", 4)).toBe(4);
  });

  it("leaves a heading with nothing under it out of a preview", () => {
    expect(previewOfMarks("**What went well?**\n\n**What was hard?**\nThe rain")).toBe("What was hard?\nThe rain");
    expect(wordsOf(readMarks("- **a** b")[0])).toBe("a b");
  });
});
