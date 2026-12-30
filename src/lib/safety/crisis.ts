// The M8 after-save check (decisions 124/125; rules in the shared contract
// content/contracts/crisis-keywords.json, written by UX in
// specs/crisis-keywords-1.0.md). It runs in the browser only: nothing about
// a match is sent, stored, logged or reported anywhere. A direct match opens
// the safety card and does nothing else.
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
  // The rows that don't say it directly, by language (contracts/crisis-direct.json): numbers from 1 over
  // phrases, phrases_unaccented and stems, in that order. Without it every row is direct.
  not_direct?: Record<string, number[]>;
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
const startingAt = (words: string[], i: number, phrases: ByFirstWord) => phrases.get(words[i])?.filter((phrase) => phrase.every((w, k) => words[i + k] === w)) ?? [];
const holdsAny = (words: string[], phrases: ByFirstWord) => words.some((_, i) => startingAt(words, i, phrases).length > 0);
// The places of all words that belong to one of the phrases.
const placesOf = (words: string[], phrases: ByFirstWord) => words.flatMap((_, i) => startingAt(words, i, phrases).flatMap((phrase) => phrase.map((_, k) => i + k)));

// The list's phrases, cleaned once for each list and kept: cleaning thousands
// of them again at every check would make each check slow. The list with the
// typo rule and the one without it hold the same languages.
type Prepared = { stems: string[]; words: ByFirstWord; kept: ByFirstWord; parts: string[]; latin: string[]; forgive: WeakMap<Typos, ReturnType<typeof typoRule>> };
type Languages = CrisisKeywords["languages"];
const prepared = new WeakMap<Languages, Prepared>();
const preparedDirect = new WeakMap<Languages, { notDirect: object; list: Prepared }>();

function everyRow(languages: Languages): Prepared {
  const found = prepared.get(languages);
  if (found) return found;
  const list = prepare(languages, {});
  prepared.set(languages, list);
  return list;
}

// The direct rows alone.
function directRows({ languages, not_direct: notDirect }: CrisisKeywords): Prepared {
  if (!notDirect) return everyRow(languages);
  const found = preparedDirect.get(languages);
  if (found?.notDirect === notDirect) return found.list;
  const list = prepare(languages, notDirect);
  preparedDirect.set(languages, { notDirect, list });
  return list;
}

function prepare(languages: Languages, without: Record<string, number[]>): Prepared {
  const all: Prepared = { stems: [], words: new Map(), kept: new Map(), parts: [], latin: [], forgive: new WeakMap() };
  const addWhole = (to: ByFirstWord, phrases: string[]) => {
    for (const p of phrases) {
      const words = p.split(" ");
      push(to, words[0], words);
    }
  };
  for (const [code, list] of Object.entries(languages)) {
    // The rows are counted in this order, the ones that clean to nothing too.
    const left = new Set(without[code]);
    let row = 0;
    const cleaned = (phrases: string[] | undefined, stripMarks: boolean) =>
      (phrases ?? [])
        .filter(() => !left.has(++row))
        .map((p) => normalizeForCrisis(p, stripMarks))
        .filter((p) => p !== "");
    const kept = list.match === "word" && list.diacritics === "keep";
    const phrases = cleaned(list.phrases, list.match === "word" && !kept);
    const unaccented = cleaned(list.phrases_unaccented, false);
    all.stems.push(...cleaned(list.stems, true));
    if (list.match === "substring") all.parts.push(...phrases);
    else if (kept) addWhole(all.kept, [...phrases, ...unaccented]);
    else all.latin.push(...phrases);
  }
  addWhole(all.words, all.latin);
  return all;
}

// The typo rule's own order of the phrases, made at the first text that needs it.
function forgives(list: Prepared, typos: Typos, words: string[], rightlySpelled?: () => Set<number>): boolean {
  let rule = list.forgive.get(typos);
  if (!rule) list.forgive.set(typos, (rule = typoRule(list.latin, typos)));
  return rule(words, rightlySpelled);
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
// With the direct rows alone, the same; only a word of any phrase the text holds, direct or not, is spelled
// as the list has it, so it's no typing mistake for a direct phrase that looks like it.
function matches(text: string, keywords: CrisisKeywords, direct: boolean): boolean {
  if (!text.trim()) return false;
  const latin = normalizeForCrisis(text, true);
  const raw = normalizeForCrisis(text, false);
  const latinWords = latin.split(" ");
  const rawWords = raw.split(" ");
  const list = direct ? directRows(keywords) : everyRow(keywords.languages);
  const listed = () => {
    const all = everyRow(keywords.languages);
    const inStems = latinWords.flatMap((word, i) => (all.stems.some((p) => word.includes(p)) ? [i] : []));
    return new Set([...placesOf(latinWords, all.words), ...placesOf(rawWords, all.kept), ...inStems]);
  };
  return (
    list.stems.some((p) => latin.includes(p)) ||
    holdsAny(latinWords, list.words) ||
    holdsAny(rawWords, list.kept) ||
    list.parts.some((p) => raw.includes(p)) ||
    (keywords.typos !== undefined && forgives(list, keywords.typos, latinWords, direct ? listed : undefined))
  );
}

// An entry can hold marks for bold and italics, and a mark can stand in the
// middle of a phrase: the text is read as it is saved, and without its marks.
function holds(text: string, keywords: CrisisKeywords | null, direct: boolean): boolean {
  if (!keywords) return false;
  const bare = withoutMarks(text);
  return matches(text, keywords, direct) || (bare !== text && matches(bare, keywords, direct));
}

// Two questions (UX, 29 Dec). Whether the text holds anything of the list: such a tag stays out of the lists and
// such a moment isn't brought back. It opens nothing.
export const flagsCrisis = (text: string, keywords: CrisisKeywords | null): boolean => holds(text, keywords, false);

// Whether it says it directly: only this opens the help card. A phrase that isn't direct never hides a direct one beside it.
export const flagsDirect = (text: string, keywords: CrisisKeywords | null): boolean => holds(text, keywords, true);

// Whether the server's yes to a text counts. It can have a newer list: what only the server knows opens the card, what
// this list has as not direct doesn't.
export const trustsServer = (text: string, keywords: CrisisKeywords | null): boolean => flagsDirect(text, keywords) || !flagsCrisis(text, keywords);
