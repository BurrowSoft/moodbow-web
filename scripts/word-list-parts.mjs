import { createHash } from "node:crypto";

// The word list as the browser gets it, in two files made from the one contract
// (content/contracts/crisis-keywords.json): the exact list, which the pages hold, and the typo
// rule's part, which they load afterwards. Both carry the contract's version. The contract's
// examples (its fixture) are in neither. The exact list also has the numbers of the rows that aren't
// direct (content/contracts/crisis-direct.json), so that file never goes to the browser itself.
// src/lib/safety/typoRule.test.ts fails if a file isn't what this makes.
export const PARTS = { exact: "src/lib/safety/exactList.json", typos: "public/word-typos.json" };

// The marks are row numbers, so they count for the very list they were made from (its git blob id).
// With any other list they'd point at the wrong rows: then none counts, and every row is direct.
export function notDirectRows(bytes, marks) {
  const id = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  return marks.source === id ? marks.not_direct : {};
}

// bytes: the contract's file as it is.
export function wordListParts(bytes, marks) {
  const { version, languages, typos } = JSON.parse(bytes.toString("utf8"));
  return { exact: `${JSON.stringify({ version, languages, not_direct: notDirectRows(bytes, marks) })}\n`, typos: `${JSON.stringify({ version, typos })}\n` };
}
