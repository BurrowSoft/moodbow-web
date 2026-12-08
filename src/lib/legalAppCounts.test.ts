// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// G2 (the web flip list): the mobile app sends first-party daily counts (sounds_opened among them), so no privacy
// text may say it sends none, in any language and inside any pending block (a block turned on later would publish
// it). The app's own counting line belongs to the app release.
const DIR = path.join(process.cwd(), "content", "legal");
const CLAIMS = [/mobile app sends no analytics/i, /app para teléfonos no envía analítica/i, /app\b[^.]{0,40}\bno (analytics|analítica)/i];

describe("no privacy text says the app sends no analytics", () => {
  const files = readdirSync(DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(path.join(DIR, d.name)).filter((f) => f.endsWith(".md")).map((f) => path.join(d.name, f)));

  it("there are legal files to check", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files).toContain(path.join("en", "privacy.md"));
  });

  it.each(files)("%s", (file) => {
    const text = readFileSync(path.join(DIR, file), "utf8");
    for (const claim of CLAIMS) expect(claim.test(text), `${file}: ${claim}`).toBe(false);
  });
});
