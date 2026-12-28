// The M8 after-save check (decisions 124/125; rules in the shared contract
// content/contracts/crisis-keywords.json, written by UX in
// specs/crisis-keywords-1.0.md). It runs in the browser only: nothing about
// a match is sent, stored, logged or reported anywhere. A match only opens
// the safety card.
import { withoutMarks } from "@/lib/journal/textMarks";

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

// The list's phrases, cleaned once for each list and kept: cleaning thousands
// of them again at every check would make each check slow.
type Prepared = { stems: string[]; words: string[]; kept: string[]; parts: string[] };
const prepared = new WeakMap<CrisisKeywords, Prepared>();

function prepare(keywords: CrisisKeywords): Prepared {
  const found = prepared.get(keywords);
  if (found) return found;
  const all: Prepared = { stems: [], words: [], kept: [], parts: [] };
  const add = (to: string[], phrases: string[], stripMarks: boolean, whole: boolean) => {
    for (const phrase of phrases) {
      const p = normalizeForCrisis(phrase, stripMarks);
      if (p) to.push(whole ? ` ${p} ` : p);
    }
  };
  for (const list of Object.values(keywords.languages)) {
    add(all.stems, list.stems ?? [], true, false);
    if (list.match === "substring") add(all.parts, list.phrases, false, false);
    else if (list.diacritics === "keep") add(all.kept, [...list.phrases, ...(list.phrases_unaccented ?? [])], false, true);
    else add(all.words, list.phrases, true, true);
  }
  prepared.set(keywords, all);
  return all;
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
function matches(text: string, keywords: CrisisKeywords): boolean {
  if (!text.trim()) return false;
  const words = ` ${normalizeForCrisis(text, true)} `;
  const raw = normalizeForCrisis(text, false);
  const kept = ` ${raw} `;
  const list = prepare(keywords);
  return (
    list.stems.some((p) => words.includes(p)) ||
    list.words.some((p) => words.includes(p)) ||
    list.kept.some((p) => kept.includes(p)) ||
    list.parts.some((p) => raw.includes(p))
  );
}

// An entry can hold marks for bold and italics, and a mark can stand in the
// middle of a phrase: the text is read as it is saved, and without its marks.
export function flagsCrisis(text: string, keywords: CrisisKeywords | null): boolean {
  if (!keywords) return false;
  const bare = withoutMarks(text);
  return matches(text, keywords) || (bare !== text && matches(bare, keywords));
}
