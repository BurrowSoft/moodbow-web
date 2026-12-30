// Copies the shared contracts from the app repo (supabase/contracts) into
// content/contracts, byte for byte, and pins what was copied in
// content/contracts/SOURCE.json (the app commit and each file's SHA-256).
// The app repo is the source of truth (decision 99); the web never edits
// these files, it re-syncs them. src/lib/contracts.test.ts fails if a file
// no longer matches its pin (an editor stripping trailing spaces, say).
//
//   node scripts/sync-contracts.mjs [ref]     (default: the app's master)
//
// Needs the GitHub CLI (gh), signed in with read access to the app repo.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARTS, wordListParts } from "./word-list-parts.mjs";

const REPO = "BurrowSoft/moodbow-app";
const DIR = "supabase/contracts";
export const FILES = ["ai-plan.json", "appointment.json", "bo.md", "colour-map.json", "countries.json", "crisis-keywords.json", "crisis-typo-cases.json", "day-check-ins.json", "errors.md", "export-csv.json", "export-text.md", "export_fixture.json", "export_fixture.txt", "get-help-label.json", "late-note.json", "letters.json", "mood-faces.json", "mood-prompts.json", "on-this-day.json", "patterns.json", "plus-entitlement.json", "prompts-library.json", "prompts.json", "reflect.md", "reminders.json", "report.md", "safety-plan.json", "search-fold.json", "share-cards.json", "showed-up.json", "text-marks.json", "toolbox.json", "what-lifts-me.json", "year-card.json", "year-review.json", "your-week.json"];

// Files held at another app commit than the one synced, with why. Each is listed in SOURCE.json's
// "held". Drop an entry once the app's master carries that file's version.
// None held since the 7 Dec sync at app master 0b0a4c72: the web renders "My suggestions" (export-text.md, 048), so
// the text export and its fixtures are the app's again (#456 had held them at 59438be9).
// How bold, italics and lists stand in an entry's text comes ahead too, until the app's master has it.
// The two exports and a day's check-ins as well.
const EXPORTS = "55a90d5381f0506a1c2428599795a13c78d34000";
// The help word list, version 9, and its shared cases come ahead of the other files: they stay at the app commit in SOURCE.json.
export const HELD = {
  "crisis-keywords.json": "bfec4b5335aafd6d5f0f4bcdfd0be2bcf6d47f7d",
  "crisis-typo-cases.json": "bfec4b5335aafd6d5f0f4bcdfd0be2bcf6d47f7d",
  "day-check-ins.json": EXPORTS,
  "export-csv.json": EXPORTS,
  "export-text.md": EXPORTS,
  "export_fixture.json": EXPORTS,
  "export_fixture.txt": EXPORTS,
  "text-marks.json": "7da3c16c497d0a996b3a1fbfb1e8b9c35ffd2958",
};

const gh = (path, accept) => execFileSync("gh", ["api", ...(accept ? ["-H", `Accept: ${accept}`] : []), path], { stdio: ["ignore", "pipe", "inherit"] });

const ref = process.argv[2] ?? "master";
const commit = gh(`repos/${REPO}/commits/${ref}`).toString().match(/"sha":\s*"([0-9a-f]{40})"/)[1];
const out = join(import.meta.dirname, "..", "content", "contracts");
const pins = {};
for (const name of FILES) {
  const bytes = gh(`repos/${REPO}/contents/${DIR}/${name}?ref=${HELD[name] ?? commit}`, "application/vnd.github.raw");
  writeFileSync(join(out, name), bytes);
  pins[name] = createHash("sha256").update(bytes).digest("hex");
  console.log(`${name}  ${bytes.length} bytes  ${pins[name].slice(0, 12)}${HELD[name] ? `  (held at ${HELD[name].slice(0, 7)})` : ""}`);
}
writeFileSync(join(out, "SOURCE.json"), `${JSON.stringify({ repo: REPO, path: DIR, commit, held: HELD, sha256: pins }, null, 2)}\n`);
const parts = wordListParts(JSON.parse(readFileSync(join(out, "crisis-keywords.json"), "utf8")));
for (const [part, path] of Object.entries(PARTS)) writeFileSync(join(import.meta.dirname, "..", path), parts[part]);
console.log(`pinned to ${REPO}@${commit.slice(0, 7)}`);
