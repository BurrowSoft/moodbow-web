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
import { notDirectRows, PARTS, wordListParts } from "./word-list-parts.mjs";

const REPO = "BurrowSoft/moodbow-app";
const DIR = "supabase/contracts";
export const FILES = ["ai-plan.json", "appointment.json", "bo.md", "colour-map.json", "countries.json", "crisis-direct.json", "crisis-keywords.json", "crisis-typo-cases.json", "day-check-ins.json", "errors.md", "export-csv.json", "export-text.md", "export_fixture.json", "export_fixture.txt", "get-help-label.json", "letters.json", "mood-faces.json", "mood-prompts.json", "on-this-day.json", "patterns.json", "plus-entitlement.json", "prompts-library.json", "prompts.json", "reflect.md", "reminders.json", "report.md", "safety-plan.json", "search-fold.json", "share-cards.json", "showed-up.json", "text-marks.json", "toolbox.json", "what-lifts-me.json", "year-card.json", "year-review.json", "your-week.json"];

// Files held at another app commit than the one synced, with why. Each is listed in SOURCE.json's
// "held". Drop an entry once the app's master carries that file's version.
// None held since the 30 Dec sync at app master 1c11d039.
export const HELD = {};

// Files the website changed first, on purpose; the app takes over the same bytes (decision 99 as ever after that).
// A sync leaves them as they are here and pins that. Drop an entry once the app's master has the same file: the sync says when.
// your-week.json: version 3, a line for every week (30 Dec 2026).
export const AHEAD = ["your-week.json"];

const gh = (path, accept) => execFileSync("gh", ["api", ...(accept ? ["-H", `Accept: ${accept}`] : []), path], { stdio: ["ignore", "pipe", "inherit"] });

const ref = process.argv[2] ?? "master";
const commit = gh(`repos/${REPO}/commits/${ref}`).toString().match(/"sha":\s*"([0-9a-f]{40})"/)[1];
const out = join(import.meta.dirname, "..", "content", "contracts");
const pins = {};
for (const name of FILES) {
  const theirs = gh(`repos/${REPO}/contents/${DIR}/${name}?ref=${HELD[name] ?? commit}`, "application/vnd.github.raw");
  const bytes = AHEAD.includes(name) ? readFileSync(join(out, name)) : theirs;
  if (AHEAD.includes(name)) console.log(bytes.equals(theirs) ? `${name}: the app has the same file now, drop it from AHEAD` : `${name}: left as it is here (AHEAD)`);
  writeFileSync(join(out, name), bytes);
  pins[name] = createHash("sha256").update(bytes).digest("hex");
  console.log(`${name}  ${bytes.length} bytes  ${pins[name].slice(0, 12)}${HELD[name] ? `  (held at ${HELD[name].slice(0, 7)})` : ""}`);
}
writeFileSync(join(out, "SOURCE.json"), `${JSON.stringify({ repo: REPO, path: DIR, commit, held: HELD, ahead: AHEAD, sha256: pins }, null, 2)}\n`);
const list = readFileSync(join(out, "crisis-keywords.json"));
const marks = JSON.parse(readFileSync(join(out, "crisis-direct.json"), "utf8"));
if (notDirectRows(list, marks) !== marks.not_direct) console.log("crisis-direct.json is for another word list: every row counts as direct");
const parts = wordListParts(list, marks);
for (const [part, path] of Object.entries(PARTS)) writeFileSync(join(import.meta.dirname, "..", path), parts[part]);
console.log(`pinned to ${REPO}@${commit.slice(0, 7)}`);
