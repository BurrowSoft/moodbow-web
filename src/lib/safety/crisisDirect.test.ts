// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { notDirectRows, wordListParts } from "../../../scripts/word-list-parts.mjs";
import { tagsFlagCrisis } from "@/lib/journal/tags";
import { ALL_KEYWORDS } from "./allKeywords";
import { flagsCrisis, flagsDirect, normalizeForCrisis, trustsServer, type CrisisKeywords } from "./crisis";
import { CRISIS_KEYWORDS } from "./keywords";

// The second question beside "does it hold anything of the list": is it a direct phrase? Only that opens the help
// card. The same cases as the app's (supabase/functions/_shared/crisis_direct_test.ts). The texts come from the
// contract by row, never written here, and a failure names language and row only.
const contracts = join(process.cwd(), "content", "contracts");
const bytes = readFileSync(join(contracts, "crisis-keywords.json"));
const contract = JSON.parse(bytes.toString("utf8")) as CrisisKeywords & { fixture: { should_flag: string[]; should_not_flag: string[] } };
const marks = JSON.parse(readFileSync(join(contracts, "crisis-direct.json"), "utf8")) as { source: string; not_direct: Record<string, number[]> };
// What a page checks with once the typo rule's part is there.
const real: CrisisKeywords = { ...CRISIS_KEYWORDS!, typos: contract.typos };

type Row = { lang: string; row: number; text: string; stem: boolean; direct: boolean };
const rows: Row[] = Object.entries(contract.languages).flatMap(([lang, l]) => {
  const plain = [...l.phrases, ...(l.phrases_unaccented ?? [])];
  return [...plain, ...(l.stems ?? [])].map((text, i) => ({ lang, row: i + 1, text, stem: i >= plain.length, direct: !marks.not_direct[lang].includes(i + 1) }));
});
const direct = rows.filter((r) => r.direct);
const others = rows.filter((r) => !r.direct);
const names = (list: Row[]) => list.map((r) => `${r.lang} ${r.row}`);
const numbers = (list: unknown[]) => list.length;

// Letter for letter, as the check reads the row's own list.
const clean = (r: Row, text: string) => {
  const l = contract.languages[r.lang];
  return normalizeForCrisis(text, r.stem || (l.match === "word" && l.diacritics !== "keep"));
};
const wanted = new Map(direct.map((r) => [r, r.stem || contract.languages[r.lang].match === "substring" ? clean(r, r.text) : ` ${clean(r, r.text)} `]));
const holdsDirect = (text: string) => direct.some((d) => ` ${clean(d, text)} `.includes(wanted.get(d)!));

describe("the direct rows of the real list", () => {
  it("the marks were made from this very list, and are in what the page loads", () => {
    expect(notDirectRows(bytes, marks) === marks.not_direct, "crisis-direct.json is for another list").toBe(true);
    expect([rows, direct, others].map(numbers)).toEqual([3572, 2008, 1564]);
    for (const [lang, off] of Object.entries(marks.not_direct)) {
      const count = rows.filter((r) => r.lang === lang).length;
      expect(new Set(off).size, lang).toBe(off.length);
      expect(off.every((n) => Number.isInteger(n) && n >= 1 && n <= count), lang).toBe(true);
    }
    expect(CRISIS_KEYWORDS!.not_direct).toEqual(marks.not_direct);
    expect(ALL_KEYWORDS!.not_direct).toEqual(marks.not_direct);
  });

  it("every direct row is direct, and every row is still found", () => {
    expect(names(direct.filter((r) => !flagsDirect(r.text, real)))).toEqual([]);
    expect(names(rows.filter((r) => !flagsCrisis(r.text, real)))).toEqual([]);
  });

  it("another row is direct only when a direct one stands inside it", () => {
    const still = others.filter((r) => flagsDirect(r.text, real));
    expect(names(still.filter((r) => !holdsDirect(r.text)))).toEqual([]);
    expect(still.length).toBeLessThan(others.length / 2);
  });

  it("one that isn't direct never hides a direct one, before it or after it", () => {
    const hidden: Row[] = [];
    for (const lang of Object.keys(contract.languages)) {
      const other = others.find((r) => r.lang === lang && !flagsDirect(r.text, real));
      expect(other !== undefined, lang).toBe(true);
      for (const d of direct.filter((r) => r.lang === lang)) {
        if (!flagsDirect(`${other!.text}. ${d.text}.`, real) || !flagsDirect(`${d.text}. ${other!.text}.`, real)) hidden.push(d);
      }
    }
    expect(names(hidden)).toEqual([]);
  });

  it("never direct where nothing is found", () => {
    contract.fixture.should_not_flag.forEach((text, i) => expect(flagsDirect(text, real), `should_not_flag ${i}`).toBe(false));
    contract.fixture.should_flag.forEach((text, i) => expect(flagsCrisis(text, real) || !flagsDirect(text, real), `should_flag ${i}`).toBe(true));
    expect(flagsDirect("", real)).toBe(false);
    expect(flagsDirect(direct[0].text, null)).toBe(false);
  });

  it("marks made from another list, or a list changed since: every row is direct", () => {
    const other = Buffer.from(JSON.stringify({ ...contract, version: contract.version + 1 }));
    for (const [list, from] of [
      [other, marks],
      [bytes, { ...marks, source: "another" }],
    ] as const) {
      const made = JSON.parse(wordListParts(list, from).exact) as CrisisKeywords;
      expect(made.not_direct).toEqual({});
      expect(names(rows.filter((r) => !flagsDirect(r.text, { ...made, typos: contract.typos })))).toEqual([]);
    }
  });

  // Its own part has no exception words, so a line of ours counts as a mistake, and that has to open the card.
  it("the line the browser test saves (e2e/journey/word-typos.spec.ts) is a mistake in a direct phrase, and none with the real part", () => {
    const line = (JSON.parse(readFileSync(join(process.cwd(), "src", "messages", "it.json"), "utf8")) as { letters: { deleteBody: string } }).letters.deleteBody;
    expect(flagsDirect(line, { ...real, typos: { word: 4, phrase: 8, single: 7, exempt: {} } })).toBe(true);
    expect(flagsCrisis(line, real)).toBe(false);
  });

  it("tags open the card for a direct one only", () => {
    const quiet = others.filter((r) => r.lang === "en" && !flagsDirect(r.text, real));
    expect(quiet.length).toBeGreaterThan(0);
    expect(names(quiet.filter((r) => tagsFlagCrisis(["Rain", r.text], real)))).toEqual([]);
    expect(names(direct.filter((r) => r.lang === "en" && !tagsFlagCrisis(["Rain", r.text], real)))).toEqual([]);
  });
});

// Made-up phrases: 1 and 3 are direct, 2 is one letter from 1.
const MADE_UP: CrisisKeywords = {
  version: 1,
  languages: { en: { match: "word", phrases: ["purple lanterns dancing", "purple lantern dancing", "quietly yellow"] } },
  typos: { word: 4, phrase: 8, single: 9, exempt: {} },
  not_direct: { en: [2] },
};

describe("the direct rows of a made-up list", () => {
  it.each([
    ["so many purple lanterns dancing tonight", true, true],
    // A mistake in a direct one.
    ["purple lantrens dancing", true, true],
    // As the list has it, so no mistake for the direct one.
    ["purple lantern dancing", true, false],
    // A mistake in the other one.
    ["purple lantxrn dancing", true, false],
    ["purple lantern dancing, quietly yellow", true, true],
    ["quietly yellow, purple lantern dancing", true, true],
    ["purple lantern dancing, purple lantrens dancing", true, true],
    ["green lanterns dancing", false, false],
    // Found only once the text's marks for bold are out.
    ["purple lantern**'s** dancing", true, true],
    ["purple lante**'rn** dancing", true, false],
  ])("%s: found %s, direct %s", (text, found, isDirect) => {
    expect([flagsCrisis(text, MADE_UP), flagsDirect(text, MADE_UP)]).toEqual([found, isDirect]);
  });

  it("the server's yes counts for what's direct, and for what only the server knows", () => {
    expect(trustsServer("quietly yellow", MADE_UP)).toBe(true);
    expect(trustsServer("purple lantern dancing", MADE_UP)).toBe(false);
    expect(trustsServer("tall trees", MADE_UP)).toBe(true);
    expect(trustsServer("tall trees", null)).toBe(true);
  });

  it("rows are counted over phrases, unaccented ones and stems, one that cleans to nothing too", () => {
    const list: CrisisKeywords = {
      version: 1,
      languages: {
        one: { match: "word", diacritics: "keep", phrases: ["...", "purple lanterns"], phrases_unaccented: ["quietly yellow", "tall trees"] },
        two: { match: "word", phrases: ["green kettle", "!"], stems: ["moonbeam", "starfish"] },
        three: { match: "substring", phrases: ["silver spoon", "golden fork"] },
      },
      not_direct: { one: [3], two: [3], three: [1] },
    };
    const isDirect = (texts: string[]) => texts.map((t) => [flagsCrisis(t, list), flagsDirect(t, list)]);
    expect(isDirect(["purple lanterns", "tall trees", "green kettle", "manystarfishes", "golden fork"])).toEqual(Array(5).fill([true, true]));
    expect(isDirect(["quietly yellow", "manymoonbeams", "silver spoon"])).toEqual(Array(3).fill([true, false]));
  });

  it("a word of any phrase the text holds is spelled as the list has it, whichever list the phrase is in", () => {
    const list: CrisisKeywords = {
      version: 1,
      languages: {
        kept: { match: "word", diacritics: "keep", phrases: ["quietly yellow"] },
        latin: { match: "word", phrases: ["quietly yellows", "moonbeams"], stems: ["moonbeam"] },
      },
      typos: { word: 4, phrase: 8, single: 9, exempt: {} },
      not_direct: { kept: [1], latin: [3] },
    };
    const both = (text: string) => [flagsCrisis(text, list), flagsDirect(text, list)];
    expect(both("quietly yellow")).toEqual([true, false]);
    expect(both("quietly yelows")).toEqual([true, true]);
    expect(both("one moonbeam")).toEqual([true, false]);
    expect(both("one monbeams")).toEqual([true, true]);
  });

  it("other marks for the same list are read anew", () => {
    const other: CrisisKeywords = { ...MADE_UP, not_direct: { en: [1, 3] } };
    expect(flagsDirect("quietly yellow", MADE_UP)).toBe(true);
    expect(flagsDirect("quietly yellow", other)).toBe(false);
    expect(flagsDirect("quietly yellow", MADE_UP)).toBe(true);
  });

  it("without marks every row is direct", () => {
    const all = { ...MADE_UP, not_direct: undefined };
    for (const text of [...MADE_UP.languages.en.phrases, "purple lantxrn dancing", "nothing of it"]) expect(flagsDirect(text, all), text).toBe(flagsCrisis(text, all));
  });
});

describe("who asks which question", () => {
  it("only what leaves a tag or a moment out asks for any match; everything that opens the card asks for a direct one", () => {
    const src = join(process.cwd(), "src");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    const asks = (name: string) =>
      files
        .filter((f) => new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from "[^"]*safety/crisis"`).test(readFileSync(join(src, f), "utf8")))
        .map((f) => relative(src, join(src, f)).replaceAll("\\", "/").replace("app/[locale]/", ""))
        .sort();
    expect(asks("flagsCrisis")).toEqual(["lib/journal/onThisDay.ts", "lib/journal/yearReview.ts", "lib/plus/tagPatterns.ts", "lib/plus/whatLiftsMe.ts"]);
    expect(asks("flagsDirect")).toEqual(["app/bo/BoConversation.tsx", "app/entries/EntryEditor.tsx", "app/me/letters/LettersEditor.tsx", "app/me/routine/RoutineEditor.tsx", "lib/journal/tags.ts"]);
  });
});
