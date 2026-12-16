import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isChristmas } from "./christmas";

describe("the Christmas look's dates", () => {
  it("shows through 6 January 2027, wherever the visitor is", () => {
    expect(isChristmas(Date.parse("2026-12-25T00:00:00Z"), true)).toBe(true);
    expect(isChristmas(Date.parse("2027-01-06T23:59:59-12:00"), true)).toBe(true);
  });

  it("is off after it, with no release", () => {
    expect(isChristmas(Date.parse("2027-01-07T00:00:00-12:00"), true)).toBe(false);
    expect(isChristmas(Date.parse("2027-12-25T00:00:00Z"), true)).toBe(false);
  });

  it("the switch turns it off early", () => {
    expect(isChristmas(Date.parse("2026-12-25T00:00:00Z"), false)).toBe(false);
  });

  // The drawings, the date, or PageShell's `festive`. Not the word: Plus has a Christmas plan of its own.
  const LOOK = /(components\/Christmas|lib\/christmas)"|<PageShell\b[^>]*\sfestive\b/;

  // Someone having a bad day shouldn't get snow in the diary: a page joins this list only on purpose.
  it("is only on the home page, Help's first page and Support", () => {
    const app = path.join(process.cwd(), "src/app");
    const pages = readdirSync(app, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && LOOK.test(readFileSync(path.join(app, f), "utf8")))
      .map((f) => f.replaceAll("\\", "/"));
    expect(pages.sort()).toEqual(["[locale]/help/page.tsx", "[locale]/page.tsx", "[locale]/support/page.tsx"]);
  });
});
