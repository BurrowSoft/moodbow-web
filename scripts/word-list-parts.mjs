// The word list as the browser gets it, in two files made from the one contract
// (content/contracts/crisis-keywords.json): the exact list, which the pages hold, and the typo
// rule's part, which they load afterwards. Both carry the contract's version. The contract's
// examples (its fixture) are in neither. src/lib/safety/typoRule.test.ts fails if a file isn't what this makes.
export const PARTS = { exact: "src/lib/safety/exactList.json", typos: "public/word-typos.json" };

export function wordListParts(contract) {
  const { version, languages, typos } = contract;
  return { exact: `${JSON.stringify({ version, languages })}\n`, typos: `${JSON.stringify({ version, typos })}\n` };
}
