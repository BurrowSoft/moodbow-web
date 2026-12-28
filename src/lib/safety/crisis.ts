// The M8 after-save check (decisions 124/125; rules in the shared contract
// content/contracts/crisis-keywords.json, written by UX in
// specs/crisis-keywords-1.0.md). It runs in the browser only: nothing about
// a match is sent, stored, logged or reported anywhere. A match only opens
// the safety card.
import { withoutMarks } from "@/lib/journal/textMarks";
import { push, typoRule, type Typos } from "./typoRule";

export type CrisisKeywords = {
  version: number;
  languages: Record<
    string,
    {
      match: "word" | "substring";
      phrases: string[];
      stems?: string[];
      // Rule 8 (contract v6): "keep" lists match whole words with the marks
      // kept, phrases_unaccented in the same set.
      diacritics?: "keep";
      phrases_unaccented?: string[];
    }
  >;
  // Rule 9 (contract v9): one typing mistake is forgiven. Without it, none is.
  typos?: Typos;
};

const APOSTROPHES = /[’‘ʼ]/g;
// Anything that isn't a letter, a digit or a Thai character becomes a
// space (Thai vowel and tone marks are combining marks, so they're kept by
// the Thai block, not \p{L}).
const SEPARATORS = /[^\p{L}\p{N}฀-๿]+/gu;
const COMBINING = /\p{M}/gu;

// Rule 1, and rule 2 (diacritics stripped) for the Latin-script lists only.
export function normalizeForCrisis(text: string, stripMarks: boolean): string {
  let s = text.normalize("NFKC").toLowerCase().replace(APOSTROPHES, "'").replace(/'/g, "");
  if (stripMarks) s = s.normalize("NFD").replace(COMBINING, "");
  return s.replace(SEPARATORS, " ").trim();
}

// Phrases of whole words, by their first word: a text is read once, not once
// for each of the thousands of phrases.
type ByFirstWord = Map<string, string[][]>;
const holdsAny = (words: string[], phrases: ByFirstWord) =>
  words.some((word, i) => phrases.get(word)?.some((phrase) => phrase.every((w, k) => words[i + k] === w)));

// The list's phrases, cleaned once for each list and kept: cleaning thousands
// of them again at every check would make each check slow. The list with the
// typo rule and the one without it hold the same languages.
type Prepared = { stems: string[]; words: ByFirstWord; kept: ByFirstWord; parts: string[]; latin: string[]; forgive: WeakMap<Typos, (words: string[]) => boolean> };
const prepared = new WeakMap<CrisisKeywords["languages"], Prepared>();

function prepare(languages: CrisisKeywords["languages"]): Prepared {
  const found = prepared.get(languages);
  if (found) return found;
  const all: Prepared = { stems: [], words: new Map(), kept: new Map(), parts: [], latin: [], forgive: new WeakMap() };
  const cleaned = (phrases: string[], stripMarks: boolean) => phrases.map((p) => normalizeForCrisis(p, stripMarks)).filter((p) => p !== "");
  const addWhole = (to: ByFirstWord, phrases: string[]) => {
    for (const p of phrases) {
      const words = p.split(" ");
      push(to, words[0], words);
    }
  };
  for (const list of Object.values(languages)) {
    all.stems.push(...cleaned(list.stems ?? [], true));
    if (list.match === "substring") all.parts.push(...cleaned(list.phrases, false));
    else if (list.diacritics === "keep") addWhole(all.kept, cleaned([...list.phrases, ...(list.phrases_unaccented ?? [])], false));
    else all.latin.push(...cleaned(list.phrases, true));
  }
  addWhole(all.words, all.latin);
  prepared.set(languages, all);
  return all;
}

// The typo rule's own order of the phrases, made at the first text that needs it.
function forgives(list: Prepared, typos: Typos, words: string[]): boolean {
  let rule = list.forgive.get(typos);
  if (!rule) list.forgive.set(typos, (rule = typoRule(list.latin, typos)));
  return rule(words);
}

// Rules 3–5: every list, whatever the UI language; whole words for "word"
// lists (diacritics stripped), substrings for "substring" lists (Thai,
// marks kept). Rule 7 (contract v2): a list's stems match anywhere in the
// text, inside a word too (Suizidgedanken, Jugendsuizid), diacritics stripped.
// Everything comes from the contract, so a new version's lists and stems only
// need the sync. No keywords (the contract not synced yet) → never a match.
// Rule 8 (contract v6): a "word" list with "diacritics": "keep" (Vietnamese)
// matches whole words on the text with its marks kept, so a marked phrase
// never matches its unmarked look-alike; its phrases_unaccented, the
// unmarked spellings people type, are matched the same way.
// Rule 9 (contract v9, typoRule.ts): only when nothing matched exactly, one
// typing mistake in one word of a Latin list's phrase.
function matches(text: string, keywords: CrisisKeywords): boolean {
  if (!text.trim()) return false;
  const latin = normalizeForCrisis(text, true);
  const raw = normalizeForCrisis(text, false);
  const latinWords = latin.split(" ");
  const list = prepare(keywords.languages);
  return (
    list.stems.some((p) => latin.includes(p)) ||
    holdsAny(latinWords, list.words) ||
    holdsAny(raw.split(" "), list.kept) ||
    list.parts.some((p) => raw.includes(p)) ||
    (keywords.typos !== undefined && forgives(list, keywords.typos, latinWords))
  );
}

// An entry can hold marks for bold and italics, and a mark can stand in the
// middle of a phrase: the text is read as it is saved, and without its marks.
export function flagsCrisis(text: string, keywords: CrisisKeywords | null): boolean {
  if (!keywords) return false;
  const bare = withoutMarks(text);
  return matches(text, keywords) || (bare !== text && matches(bare, keywords));
}
