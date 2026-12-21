// After `next build`: no note ("what") from content/conditions.json may appear in
// the files browsers download (.next/static). The site reads only the id → met
// map (src/lib/conditionsMet.json); this guards the built output itself, so a
// new import of conditions.json in client code fails CI (UX & PM, 21 Dec: every
// note was shipping to every visitor). Usage: node scripts/check-bundle-notes.mjs
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A stretch of each note that survives minifying as is: the longest run of plain
// ASCII text (no quotes, backslashes or non-ASCII), cut to 40 characters.
export function fragmentOf(note) {
  const runs = note.match(/[A-Za-z0-9 ,.:;()/+=-]{24,}/g) ?? [];
  const longest = runs.sort((a, b) => b.length - a.length)[0];
  return longest ? longest.trim().slice(0, 40) : null;
}

export function check(conditions, files) {
  const text = files.join("\n");
  const ids = Object.keys(conditions);
  const fragments = ids.map((id) => [id, fragmentOf(conditions[id].what ?? "")]).filter(([, f]) => f);
  const hits = fragments.filter(([, f]) => text.includes(f));
  // The map's ids must be there: proof the scan reads the files the site's code ends up in.
  const idsSeen = ids.filter((id) => text.includes(`"${id}"`) || text.includes(`'${id}'`)).length;
  return { notes: fragments.length, hits, idsSeen };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const dir = join(root, ".next", "static");
  if (!existsSync(dir)) throw new Error("no .next/static: run next build first");
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const files = walk(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(f, "utf8"));
  const conditions = JSON.parse(readFileSync(join(root, "content", "conditions.json"), "utf8"));
  const { notes, hits, idsSeen } = check(conditions, files);
  console.log(`check-bundle-notes: ${files.length} .js files, ${notes} notes checked, ${hits.length} found, ${idsSeen} ids seen`);
  for (const [id] of hits) console.log(`  note of ${id} is in the browser files`);
  if (idsSeen === 0) {
    console.log("  no condition id at all in the browser files: the scan isn't reading the right output");
    process.exit(1);
  }
  if (hits.length) process.exit(1);
}
