// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The website sends nobody to the App Store, and no switch brings it back (UX, 25 Dec 2026): no address, banner tag,
// badge, condition or tap name for it in anything the site is made from. The words about Plus bought there stay, for
// the people who have it, and they hold none of these.
const GONE = /apps\.apple\.com|itunes|appsto\.re|appstore-live|cta_store_appstore|app-store-/i;
const TEXT = /\.(tsx?|mjs|json|md|css|js|svg|html|txt|xml)$/;
const SELF = "src/lib/noAppStore.test.ts";
const files = ["src", "content", "public", "scripts"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => `${dir}/${name.split("\\").join("/")}`)
    .filter((name) => TEXT.test(name) && name !== SELF && statSync(name).isFile()),
);

describe("no way to the App Store", () => {
  it("no page, route, message, condition or public file holds one", () => {
    // The walk really reached the code, the content and the static files.
    for (const known of ["src/lib/stores.ts", "src/app/[locale]/page.tsx", "content/conditions.json", "public/favicon.svg"]) expect(files).toContain(known);
    expect(files.filter((name) => GONE.test(readFileSync(name, "utf8")))).toEqual([]);
  });

  it("only Google Play's badges are left", () => {
    expect(readdirSync("public/badges").filter((name) => !name.startsWith("google-play-"))).toEqual([]);
  });
});
