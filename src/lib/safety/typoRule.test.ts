// @vitest-environment node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { PARTS, wordListParts } from "../../../scripts/word-list-parts.mjs";
import { routing } from "@/i18n/routing";
import { ALL_KEYWORDS } from "./allKeywords";
import { flagsCrisis, normalizeForCrisis, type CrisisKeywords } from "./crisis";
import { CRISIS_KEYWORDS } from "./keywords";
import { oneMistakeApart } from "./typoRule";

// Rule 9 of the word list: one typing mistake. The cases are the app's own file
// (content/contracts/crisis-typo-cases.json, made-up words); app, server and website give the
// same answers. A failure names a number or a key, never a phrase of the real list.
type Case = { id: number; text: string; flag: boolean; why: string };
const read = <T,>(name: string) => JSON.parse(readFileSync(join(process.cwd(), "content", "contracts", name), "utf8")) as T;
const shared = read<{
  contract: CrisisKeywords;
  cases: Case[];
  without_typos: { flags: number[] };
  without_exempt: { flags: number[] };
  generated: { made: number; yes: number; sha256: string };
}>("crisis-typo-cases.json");
const real = read<CrisisKeywords & { fixture: { should_flag: string[]; should_not_flag: string[] } }>("crisis-keywords.json");
const exactOnly: CrisisKeywords = { version: real.version, languages: real.languages };

describe("the typo rule, on the shared cases", () => {
  const flagged = (list: CrisisKeywords) => shared.cases.filter((c) => flagsCrisis(c.text, list)).map((c) => c.id);

  it("each case", () => {
    expect(shared.cases.length).toBeGreaterThan(70);
    for (const c of shared.cases) expect(flagsCrisis(c.text, shared.contract), `${c.id}: ${c.why}`).toBe(c.flag);
  });

  it("a list without the rule forgives nothing; one without exception words takes real words for mistakes", () => {
    const { typos, ...without } = shared.contract;
    expect(flagged(without)).toEqual(shared.without_typos.flags);
    expect(flagged({ ...shared.contract, typos: { ...typos!, exempt: {} } })).toEqual(shared.without_exempt.flags);
  });

  it("mistakes made from the real list: the app's answers, one by one", () => {
    let answers = "";
    for (const code of ["en", "es", "pt", "de", "fr", "it", "id"]) {
      for (const phrase of new Set(real.languages[code].phrases.map((p) => normalizeForCrisis(p, true)))) {
        const words = phrase.split(" ");
        words.forEach((w, i) => {
          if (w.length < 4) return;
          const k = 1 + ((phrase.length + i) % (w.length - 2));
          const before = w.slice(0, k);
          const after = w.slice(k + 1);
          for (const typed of [`${before}${w[k + 1]}${w[k]}${w.slice(k + 2)}`, `${before}${after}`, `${before}x${w.slice(k)}`, `${before}x${after}`]) {
            answers += flagsCrisis(words.with(i, typed).join(" "), real) ? "1" : "0";
          }
        });
      }
    }
    expect(answers.length).toBe(shared.generated.made);
    expect(answers.split("1").length - 1).toBe(shared.generated.yes);
    expect(createHash("sha256").update(answers).digest("hex")).toBe(shared.generated.sha256);
  });

  it("the word itself, an empty one, and one another letter begins are no mistakes", () => {
    for (const [wanted, typed] of [["lantern", "lantern"], ["", ""], ["lantern", ""], ["", "l"], ["lantern", "rantern"], ["ab", "ba"]]) {
      expect(oneMistakeApart(wanted, typed), `${wanted} ${typed}`).toBe(false);
    }
  });
});

describe("the exact answers", () => {
  // The check as it was before version 9: every phrase looked for in the whole text.
  const phrases = { stems: [] as string[], words: [] as string[], kept: [] as string[], parts: [] as string[] };
  for (const list of Object.values(real.languages)) {
    const clean = (all: string[], stripMarks: boolean) => all.map((p) => normalizeForCrisis(p, stripMarks)).filter(Boolean);
    phrases.stems.push(...clean(list.stems ?? [], true));
    if (list.match === "substring") phrases.parts.push(...clean(list.phrases, false));
    else if (list.diacritics === "keep") phrases.kept.push(...clean([...list.phrases, ...(list.phrases_unaccented ?? [])], false).map((p) => ` ${p} `));
    else phrases.words.push(...clean(list.phrases, true).map((p) => ` ${p} `));
  }
  const before = (text: string) => {
    const words = ` ${normalizeForCrisis(text, true)} `;
    const raw = ` ${normalizeForCrisis(text, false)} `;
    return (
      phrases.stems.some((p) => words.includes(p)) ||
      phrases.words.some((p) => words.includes(p)) ||
      phrases.kept.some((p) => raw.includes(p)) ||
      phrases.parts.some((p) => raw.includes(p))
    );
  };
  const texts = new Map<string, string>();
  for (const [code, list] of Object.entries(real.languages)) {
    [...list.phrases, ...(list.phrases_unaccented ?? [])].forEach((p, i) => {
      texts.set(`${code} ${i}`, p);
      texts.set(`${code} ${i} in a sentence`, `Rain today, ${p}. Then tea!`);
      texts.set(`${code} ${i} without its last word`, p.split(" ").slice(0, -1).join(" "));
    });
  }
  real.fixture.should_flag.forEach((t, i) => texts.set(`should_flag ${i}`, t));
  real.fixture.should_not_flag.forEach((t, i) => texts.set(`should_not_flag ${i}`, t));
  const page = (value: unknown, key: string) => {
    if (typeof value === "string") texts.set(key, value);
    else for (const [k, v] of Object.entries(value as object)) page(v, `${key}.${k}`);
  };
  for (const l of routing.locales) page(JSON.parse(readFileSync(join(process.cwd(), "src", "messages", `${l}.json`), "utf8")), l);
  const keys = (flags: (text: string) => boolean) => [...texts].filter(([, text]) => flags(text)).map(([key]) => key);

  it("are the same as before, on every phrase, example and text of the site", () => {
    expect(texts.size).toBeGreaterThan(20_000);
    expect(keys((t) => flagsCrisis(t, exactOnly))).toEqual(keys(before));
  });

  it("no phrase, example or text of the site gets another answer from the typo rule", () => {
    const whole = [...texts].filter(([key]) => !key.endsWith("last word"));
    expect(whole.filter(([, t]) => flagsCrisis(t, real) !== flagsCrisis(t, exactOnly)).map(([key]) => key)).toEqual([]);
  });
});

describe("the list's two files", () => {
  it("are what the contract makes, of one version", () => {
    const contracts = join(process.cwd(), "content", "contracts");
    const made = wordListParts(readFileSync(join(contracts, "crisis-keywords.json")), read("crisis-direct.json"));
    for (const part of ["exact", "typos"] as const) {
      // Not compared as texts: a failure would print the list.
      expect(readFileSync(join(process.cwd(), PARTS[part]), "utf8") === made[part], PARTS[part]).toBe(true);
    }
    expect(CRISIS_KEYWORDS?.version).toBe(real.version);
    expect(CRISIS_KEYWORDS?.typos).toBeUndefined();
    expect(ALL_KEYWORDS?.typos?.word).toBe(4);
  });

  it("the whole list is only for the server: no \"use client\" file reaches it, through other files either", () => {
    const src = join(process.cwd(), "src");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => join(src, f));
    const code = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
    const find = (from: string, name: string) => {
      if (!/^(@\/|\.)/.test(name)) return null;
      const path = name.startsWith("@/") ? join(src, name.slice(2)) : join(dirname(from), name);
      return path.endsWith(".json") ? path : ([".ts", ".tsx", join("/", "index.ts"), join("/", "index.tsx")].map((end) => path + end).find((p) => code.has(p)) ?? null);
    };
    // What a file really loads: not what it takes only the types of.
    const loads = (f: string) =>
      [...code.get(f)!.matchAll(/^(?:import|export)\s+(?!type\s)([^;"]*?)\s*(?:from\s+)?"([^"]+)"|\bimport\("([^"]+)"\)/gm)]
        .filter(([, names]) => !/^\{(\s*type\s[^,}]+,?)+\s*\}$/.test(names ?? ""))
        .flatMap(([, , name, lazy]) => find(f, name ?? lazy) ?? []);
    // How each file got to the browser. A "use server" file stays on the server, whoever imports it.
    const way = new Map(files.filter((f) => code.get(f)!.startsWith('"use client"')).map((f) => [f, relative(src, f)]));
    expect(way.size).toBeGreaterThan(50);
    for (const [f, path] of way) {
      if (!code.has(f) || code.get(f)!.startsWith('"use server"')) continue;
      for (const next of loads(f)) if (!way.has(next)) way.set(next, `${path} > ${relative(src, next)}`);
    }
    expect(way.has(join(src, "lib", "safety", "exactList.json"))).toBe(true);
    expect([...way].filter(([f]) => /allKeywords\.ts$|crisis-(keywords|direct)\.json$/.test(f)).map(([, path]) => path)).toEqual([]);
  });
});
