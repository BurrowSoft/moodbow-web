// The typo rule's part of the word list, a file of its own (public/word-typos.json, written by
// scripts/sync-contracts.mjs). It's 29 kB packed, so no page waits for it.
export async function fetchTypos(): Promise<unknown> {
  const answer = await fetch("/word-typos.json");
  if (!answer.ok) throw new Error(`word-typos.json: ${answer.status}`);
  return answer.json();
}
