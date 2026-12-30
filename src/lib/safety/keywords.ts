import list from "./exactList.json";
import type { CrisisKeywords } from "./crisis";

// The crisis keyword list a page checks with: the version and `languages` of the shared contract
// (supabase/contracts/crisis-keywords.json in the app repo, decision 125) and the numbers of the rows that aren't direct
// (crisis-direct.json beside it), in a file of its own that npm run sync:contracts writes: the contract's examples (its fixture)
// and the typo rule's part would double what every journal page loads. The browser gets that part
// later (useWordCheck.ts); the server has it from the start (allKeywords.ts).
export const CRISIS_KEYWORDS: CrisisKeywords | null = list as CrisisKeywords;
