import contract from "../../../content/contracts/crisis-keywords.json";
import type { CrisisKeywords } from "./crisis";
import { CRISIS_KEYWORDS } from "./keywords";

// The whole word list, the typo rule's part with it, for what the server checks. Never imported by
// a "use client" file: it would double what the page loads (typoRule.test.ts). The server only asks for
// any match today; the rows that aren't direct are in it so that the other question would be answered right too.
export const ALL_KEYWORDS: CrisisKeywords | null = { ...(contract as CrisisKeywords), not_direct: CRISIS_KEYWORDS?.not_direct };
