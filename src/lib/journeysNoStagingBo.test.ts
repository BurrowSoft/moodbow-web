import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The staging journeys never reach Bo's function (e2e/journey/noBo.ts, UX and the Code Reviewer,
// 20 Dec 2026). That holds only while every journey takes `test` from ./noBo, whose automatic
// fixture answers /api/bo in the browser: a spec with Playwright's own `test` would skip it.
const dir = path.join(process.cwd(), "e2e", "journey");
const specs = readdirSync(dir).filter((f) => f.endsWith(".spec.ts"));

describe("the staging journeys and Bo's function", () => {
  it("finds the journeys", () => {
    expect(specs.length).toBeGreaterThan(0);
  });

  it.each(specs)("%s takes test from ./noBo, never from @playwright/test", (file) => {
    const source = readFileSync(path.join(dir, file), "utf8");
    expect(source).toMatch(/^import \{[^}]*\btest\b[^}]*\} from "\.\/noBo";$/m);
    const fromPlaywright = [...source.matchAll(/^import (type )?\{([^}]*)\} from "@playwright\/test";$/gm)];
    for (const [, typeOnly, names] of fromPlaywright) {
      if (typeOnly) continue;
      expect(names.split(",").map((n) => n.trim())).not.toContain("test");
    }
  });
});
