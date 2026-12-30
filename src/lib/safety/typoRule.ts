// Rule 9 (contract version 9): one typing mistake in one word of a phrase. It's
// asked only when nothing matched exactly, on the text cleaned for the Latin
// lists. The text has to hold all the phrase's words in a row, and all but one
// are the same. The other one starts with the same letter and has two
// neighbours swapped, one letter missing, one too many or one wrong. A
// correctly spelled word is never a mistake: those are the contract's `exempt`
// words, one string for each first letter.
export type Typos = { word: number; phrase: number; single: number; exempt: Record<string, string> };

// Whether `typed` is `wanted` with one mistake.
export function oneMistakeApart(wanted: string, typed: string): boolean {
  if (wanted === "" || wanted[0] !== typed[0] || wanted === typed) return false;
  if (Math.abs(wanted.length - typed.length) > 1) return false;
  let i = 1;
  while (i < wanted.length && i < typed.length && wanted[i] === typed[i]) i++;
  const same = (fromWanted: number, fromTyped: number) => wanted.slice(fromWanted) === typed.slice(fromTyped);
  if (wanted.length > typed.length) return same(i + 1, i);
  if (wanted.length < typed.length) return same(i, i + 1);
  return same(i + 1, i + 1) || (wanted[i] === typed[i + 1] && wanted[i + 1] === typed[i] && same(i + 2, i + 2));
}

export function push<K, V>(to: Map<K, V[]>, key: K, value: V) {
  const there = to.get(key);
  if (there) there.push(value);
  else to.set(key, [value]);
}

// `phrases` are the Latin lists' phrases, cleaned already. They're sorted by
// word once, here; the answer then reads a text once, not once for each phrase.
// The words at the places `rightlySpelled` gives are no mistakes either.
export function typoRule(phrases: Iterable<string>, typos: Typos): (latinWords: string[], rightlySpelled?: () => Set<number>) => boolean {
  const exempt = new Set(Object.values(typos.exempt).flatMap((line) => line.split(" ")));
  const byFirst = new Map<string, string[][]>();
  const byLast = new Map<string, string[][]>();
  const single = new Map<string, string[]>();
  for (const phrase of new Set(phrases)) {
    const words = phrase.split(" ");
    const letters = words.reduce((sum, w) => sum + w.length, 0);
    if (words.length === 1) {
      if (letters >= typos.single) push(single, phrase[0], phrase);
    } else if (letters >= typos.phrase) {
      push(byFirst, words[0], words);
      push(byLast, words[words.length - 1], words);
    }
  }
  const mistake = (wanted: string, typed: string) => wanted.length >= typos.word && oneMistakeApart(wanted, typed) && !exempt.has(typed);
  // The place of the one mistake when the phrase starts there; null when it isn't there, has two, or none.
  const at = (words: string[], start: number, phrase: string[]): number | null => {
    if (start < 0 || start + phrase.length > words.length) return null;
    let wrong: number | null = null;
    for (let i = 0; i < phrase.length; i++) {
      if (words[start + i] === phrase[i]) continue;
      if (wrong !== null || !mistake(phrase[i], words[start + i])) return null;
      wrong = start + i;
    }
    return wrong;
  };
  // One word is wrong at most, so a phrase's first or last word is right.
  return (words, rightlySpelled) => {
    let right: Set<number> | undefined;
    const counts = (place: number | null) => place !== null && !(right ??= rightlySpelled?.() ?? new Set()).has(place);
    return words.some(
      (word, i) =>
        byFirst.get(word)?.some((phrase) => counts(at(words, i, phrase))) ||
        byLast.get(word)?.some((phrase) => counts(at(words, i - phrase.length + 1, phrase))) ||
        single.get(word[0])?.some((phrase) => mistake(phrase, word) && counts(i)),
    );
  };
}
