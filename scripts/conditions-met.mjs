// Writes src/lib/conditionsMet.json: each id in content/conditions.json with its
// met (true or false), and nothing else. The site's code reads only this map
// (src/lib/conditions.ts, src/lib/legalContent.ts), so the notes ("what") stay
// in the repo and never reach a browser bundle.
// Run after changing content/conditions.json: node scripts/conditions-met.mjs
// (src/lib/conditions.test.ts fails while the file is stale.)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function metMap(conditions) {
  return Object.fromEntries(Object.entries(conditions).map(([id, c]) => [id, c.met === true]));
}

export function metFile(conditions) {
  return `${JSON.stringify(metMap(conditions), null, 2)}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const conditions = JSON.parse(readFileSync(join(root, "content/conditions.json"), "utf8"));
  writeFileSync(join(root, "src/lib/conditionsMet.json"), metFile(conditions));
}
