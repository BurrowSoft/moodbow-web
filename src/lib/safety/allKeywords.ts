import contract from "../../../content/contracts/crisis-keywords.json";
import type { CrisisKeywords } from "./crisis";

// The whole word list, the typo rule's part with it, for what the server checks. Never imported by
// a "use client" file: it would double what the page loads (typoRule.test.ts).
export const ALL_KEYWORDS: CrisisKeywords | null = contract as CrisisKeywords;
