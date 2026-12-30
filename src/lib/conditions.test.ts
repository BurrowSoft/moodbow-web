import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import conditions from "../../content/conditions.json";
import { check, fragmentOf } from "../../scripts/check-bundle-notes.mjs";
import { metFile } from "../../scripts/conditions-met.mjs";
import { conditionMet, pageGate } from "./conditions";
import conditionsMet from "./conditionsMet.json";
import { liveFeatures } from "./liveFeatures";
import { BACKUP_RETENTION_DAYS } from "./site";
import { isHiddenPage, pagePath, sitemapPaths } from "./sitemapPages";
import { needsSession } from "./supabase/proxy";

// Only the id → met map reaches the site's code, so no note ("what") lands in a browser
// bundle (UX & PM, 21 Dec: every note was shipping to every visitor).
describe("conditionsMet.json (the only part of the registry the site's code reads)", () => {
  it("is up to date with content/conditions.json (else: node scripts/conditions-met.mjs)", () => {
    const file = readFileSync(join(process.cwd(), "src", "lib", "conditionsMet.json"), "utf8").replace(/\r\n/g, "\n");
    expect(file).toBe(metFile(conditions));
  });

  it("holds ids and true/false only, no text", () => {
    expect(Object.keys(conditionsMet)).toEqual(Object.keys(conditions));
    for (const [id, met] of Object.entries(conditionsMet)) expect(typeof met, id).toBe("boolean");
  });

  it("no site module imports content/conditions.json (tests only)", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
    const imports = /(?:from\s+|import\(\s*)["'][^"']*content\/conditions\.json["']/;
    const importers = walk(join(process.cwd(), "src"))
      .filter((f) => /\.(tsx?|mjs|js)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => imports.test(readFileSync(f, "utf8")));
    expect(importers).toEqual([]);
  });

  // CI's check on the built output (scripts/check-bundle-notes.mjs, after next build).
  it("the built-output check finds every note in the whole registry and none in the map", () => {
    for (const [id, c] of Object.entries(conditions)) expect(fragmentOf(c.what), id).not.toBeNull();
    const before = check(conditions, [`JSON.parse('${JSON.stringify(conditions)}')`]);
    expect(before.hits).toHaveLength(Object.keys(conditions).length);
    const after = check(conditions, [`JSON.parse('${JSON.stringify(conditionsMet)}')`]);
    expect(after.hits).toEqual([]);
    expect(after.idsSeen).toBe(Object.keys(conditions).length);
  });
});

describe("conditions", () => {
  it("every entry has a boolean met and a description", () => {
    for (const [id, c] of Object.entries(conditions)) {
      expect(typeof c.met, id).toBe("boolean");
      expect(c.what.length, id).toBeGreaterThan(20);
    }
  });

  // A flip that depends on another: the keyboard shortcuts' Help article
  // (1.1 O) mentions "/" for search without its own gate, so shortcuts-live
  // never goes live before search-live (UX).
  it("shortcuts-live only once search-live is met", () => {
    const met = (id: string) => (conditions as Record<string, { met: boolean }>)[id]?.met === true;
    expect(!met("shortcuts-live") || met("search-live")).toBe(true);
  });

  // The same for pictures in letters: their lines in the policy and in Help sit inside the entries' ones, so the
  // letter pages would point to a picture page that says nothing about them.
  it("letter-pictures-live only once entry-pictures-live is met", () => {
    expect(!conditionMet("letter-pictures-live") || conditionMet("entry-pictures-live")).toBe(true);
  });

  // The Room's Help says you choose how your pet talks to you, which is only true once the server uses the tone.
  it("app-pet-room only once bo-tone-live is met", () => {
    expect(!conditionMet("app-pet-room") || conditionMet("bo-tone-live")).toBe(true);
  });

  // The feelings live in the Room, and their Help lines sit inside its own.
  it("app-pet-feelings only once app-pet-room is met", () => {
    expect(!conditionMet("app-pet-feelings") || conditionMet("app-pet-room")).toBe(true);
  });

  // What paws can buy is said inside the Room's Help, and the shop sells paws for it.
  it("app-paw-extras only once app-pet-room and paws-live are met, paw-shop-live only once app-paw-extras is", () => {
    expect(!conditionMet("app-paw-extras") || (conditionMet("app-pet-room") && conditionMet("paws-live"))).toBe(true);
    expect(!conditionMet("paw-shop-live") || conditionMet("app-paw-extras")).toBe(true);
  });

  // Pinned: flipping any of these is its own reviewed PR (text = enforcement).
  // Live since the first closed-test build with M7 + M8 (Vitor, decisions 162 + 164): the legal pages, account
  // deletion, export and the help card (app side; the web side comes with the web journal).
  it("what's live: the legal pages and the app's delete / export / help card", () => {
    for (const id of ["privacy-text-approved", "terms-text-approved", "delete-account-live", "export-live", "help-now-live"] as const) {
      expect(conditionMet(id), id).toBe(true);
    }
    // Decisions 44 + 84: backups are kept 8 days; the number and the flag go together.
    expect(conditionMet("backup-retention")).toBe(true);
    expect(BACKUP_RETENTION_DAYS).toBe(8);
  });

  // The web launch step (next-release.md, "Help flips with the product"):
  // the journal and the features its Help describes go live together, at
  // full parity with the app's built set (UX 2026-11-04: calendar, search,
  // the .csv, writing prompts, more cards, the Year card and import).
  // Never before the Privacy Policy and Terms are live (decisions 40 + 82):
  // sign-up opens with this step, so this stays red until the legal flip
  // is on master (reviewer #100 B1).
  it("the web launch flips as one step, after the legal pages", () => {
    expect(conditionMet("privacy-text-approved"), "privacy-text-approved").toBe(true);
    expect(conditionMet("terms-text-approved"), "terms-text-approved").toBe(true);
    expect(liveFeatures.webJournal).toBe(true);
    for (const id of [
      "web-journal-live",
      "share-cards",
      "help-now-live",
      "export-live",
      "delete-account-live",
      "calendar-live",
      "search-live",
      "export-csv-live",
      "writing-prompts",
      "share-cards-more",
      "year-card",
      "import-live",
      // UX 2026-11-04: Patterns (app #129), and the web-only shortcuts and
      // print (Web Tester K/P 🟢 on #100), launch with the journal too.
      "patterns-live",
      "shortcuts-live",
      "print-live",
    ] as const) {
      expect(conditionMet(id), id).toBe(true);
    }
  });

  // Decision 216: "Open Moodbow" since 0.9.3 (4) on closed testing; the
  // no-email start waits for 0.9.4 (UX).
  it("the app opens moodbow://app/me/backup and starts without an email (0.9.4)", () => {
    expect(conditionMet("app-open-link")).toBe(true);
    expect(conditionMet("anon-start-live")).toBe(true);
  });

  // 1.4.4 A1 (decision 269): met once moodbow-app migration 050 (consents.text_version) was on prod (#447). Since
  // the cleanup after the flip, the one tick is the only consent and nothing reads the gate: it stays met as the record.
  it("the one tick stays met (a record: the three boxes are gone)", () => {
    expect(conditionMet("one-tick-live")).toBe(true);
  });
});

describe("pageGate (fails closed)", () => {
  // An unmet gate whatever the real config says (reviewer #100 B3).
  const gate = (build: Parameters<typeof pageGate>[1]) => pageGate("privacy-text-approved", build, () => false);

  it("a met gate is live everywhere", () => {
    expect(pageGate("privacy-text-approved", { vercelEnv: "production" }, () => true)).toBe("live");
    expect(pageGate("privacy-text-approved", {}, () => true)).toBe("live");
  });

  it("unmet pages are 404 on Production, even with the drafts flag or in dev mode", () => {
    expect(gate({ vercelEnv: "production" })).toBe("hidden");
    expect(gate({ vercelEnv: "production", showDrafts: "1", nodeEnv: "development" })).toBe("hidden");
  });

  it("unmet pages are 404 when the environment is unset or unknown", () => {
    expect(gate({})).toBe("hidden");
    expect(gate({ nodeEnv: "production" })).toBe("hidden");
    expect(gate({ vercelEnv: "staging" })).toBe("hidden");
    expect(gate({ showDrafts: "true" })).toBe("hidden");
  });

  it("unmet pages are drafts only on known test builds", () => {
    expect(gate({ vercelEnv: "preview" })).toBe("draft");
    expect(gate({ vercelEnv: "development" })).toBe("draft");
    expect(gate({ nodeEnv: "development" })).toBe("draft");
    expect(gate({ nodeEnv: "production", showDrafts: "1" })).toBe("draft");
  });
});

// The legal pages' state, as the launch-step guard requires it: everything
// below follows it, so the guard is the only pinned value and this file is
// green right after the legal flip, with no edits (reviewer #100 B2).
const LEGAL = conditionMet("privacy-text-approved") && conditionMet("terms-text-approved");

describe("sitemapPaths", () => {
  it("after the web launch: the ungated pages, Help, the legal pages once live, and account deletion", () => {
    expect(sitemapPaths()).toEqual(["/", "/support", "/help", ...(LEGAL ? ["/privacy", "/terms"] : []), "/consumer-health-data", "/account-deletion"]);
  });

  it("adds a gated page once its condition is met", () => {
    expect(sitemapPaths((id) => id === "delete-account-live")).toEqual(["/", "/support", "/account-deletion"]);
  });
});

describe("isHiddenPage (the proxy's routing-level 404)", () => {
  const prod = { vercelEnv: "production" };
  const preview = { vercelEnv: "preview" };

  // TEST ONLY page (UX): a 404 on Production at the routing level, before any sign-in, so a
  // signed-out GET of www's /app/test/unavailable is a 404; a draft on test builds.
  it("the test-only couldn't-load page: never met, a 404 on Production, in every language's path", () => {
    expect(conditions["test-only-unavailable-page"].met).toBe(false);
    for (const path of ["/app/test/unavailable", "/app/test/unavailable/", "/app/test"]) {
      expect(isHiddenPage(path, prod), path).toBe(true);
      expect(isHiddenPage(path, preview), path).toBe(false);
    }
    expect(isHiddenPage(pagePath("/fr/app/test/unavailable", ["en", "fr"]), prod)).toBe(true);
  });

  it("hides the legal pages on Production until they're live, with or without a trailing slash", () => {
    for (const path of ["/privacy", "/terms", "/privacy/"]) {
      expect(isHiddenPage(path, prod), path).toBe(!LEGAL);
    }
    // Live with the web launch.
    expect(isHiddenPage("/account-deletion", prod)).toBe(false);
  });

  it("met gated pages are live on Production (the legal pages, account deletion, Help: decision 212)", () => {
    for (const path of ["/privacy", "/terms", "/account-deletion", "/privacy/", "/help", "/help/", "/help/check-ins"]) {
      expect(isHiddenPage(path, prod), path).toBe(false);
    }
  });

  it("never hides ungated or unknown paths, and shows drafts on test builds", () => {
    for (const path of ["/", "/support", "/email-confirmed", "/no-such-page"]) {
      expect(isHiddenPage(path, prod), path).toBe(false);
    }
    expect(isHiddenPage("/sign-in", preview)).toBe(false);
  });

  it("fails closed when the environment is unset", () => {
    expect(isHiddenPage("/privacy", {})).toBe(!LEGAL);
  });

  // The proxy's logic with a gate that's unmet, whatever the real config
  // says, so it stays tested once every page is live (reviewer #100 B3).
  describe("with an unmet gate", () => {
    const unmet = () => false;
    it("hidden on Production, with or without a trailing slash; a prefix gate covers what's below it", () => {
      for (const path of ["/privacy", "/terms", "/privacy/", "/account-deletion", "/help", "/help/check-ins", "/app", "/app/me"]) {
        expect(isHiddenPage(path, prod, unmet), path).toBe(true);
      }
    });
    it("a draft on Previews; fails closed with the environment unset", () => {
      expect(isHiddenPage("/privacy", preview, unmet)).toBe(false);
      expect(isHiddenPage("/privacy", {}, unmet)).toBe(true);
    });
    it("ungated and unknown paths are never hidden", () => {
      for (const path of ["/", "/support", "/email-confirmed", "/no-such-page", "/apples"]) {
        expect(isHiddenPage(path, prod, unmet), path).toBe(false);
      }
    });
  });
});

describe("pagePath (what the proxy checks)", () => {
  const locales = ["en", "th"];
  it("strips the locale prefix and percent-decodes", () => {
    expect(pagePath("/privacy", locales)).toBe("/privacy");
    expect(pagePath("/en/privacy", locales)).toBe("/privacy");
    expect(pagePath("/th", locales)).toBe("/");
    expect(pagePath("/%70rivacy", locales)).toBe("/privacy");
    expect(pagePath("/en/%74erms", locales)).toBe("/terms");
  });

  it("lowercases, because Vercel matches routes case-insensitively", () => {
    expect(pagePath("/PRIVACY", locales)).toBe("/privacy");
    expect(pagePath("/En/Account-Deletion", locales)).toBe("/account-deletion");
    expect(isHiddenPage(pagePath("/Terms", locales), { vercelEnv: "production" })).toBe(!LEGAL);
  });

  it("leaves malformed escapes alone", () => {
    expect(pagePath("/%E0%A4%A", locales)).toBe("/%e0%a4%a");
  });

  it("an encoded gated path is treated like the plain one on Production", () => {
    expect(isHiddenPage(pagePath("/%70rivacy", locales), { vercelEnv: "production" })).toBe(!LEGAL);
  });

  it("with an unmet gate, encoded and differently cased paths are still hidden (reviewer #100 B3)", () => {
    const prod = { vercelEnv: "production" };
    const unmet = () => false;
    for (const raw of ["/%70rivacy", "/Terms", "/en/%74erms", "/TH/Privacy", "/En/Account-Deletion"]) {
      expect(isHiddenPage(pagePath(raw, locales), prod, unmet), raw).toBe(true);
    }
  });
});

describe("the web journal gate (W0)", () => {
  const prod = { vercelEnv: "production" };

  it("is on, and liveFeatures.webJournal follows the condition", () => {
    expect(conditionMet("web-journal-live")).toBe(true);
    expect(liveFeatures.webJournal).toBe(conditionMet("web-journal-live"));
  });

  it("shows /app and everything below it, sign-in and forgot-password on Production", () => {
    for (const path of ["/app", "/app/me", "/app/timeline", "/sign-in", "/forgot-password"]) {
      expect(isHiddenPage(path, prod), path).toBe(false);
    }
    expect(isHiddenPage("/apples", prod)).toBe(false);
    expect(isHiddenPage("/app", { vercelEnv: "preview" })).toBe(false);
  });

  it("never lists the signed-in area in the sitemap, even when live", () => {
    expect(sitemapPaths(() => true)).toEqual(["/", "/support", "/help", "/privacy", "/terms", "/consumer-health-data", "/account-deletion"]);
  });
});

describe("needsSession (proxy session refresh)", () => {
  it("only for the signed-in area and the auth pages", () => {
    for (const path of ["/app", "/app/me", "/sign-in", "/forgot-password", "/auth/reset-password"]) expect(needsSession(path), path).toBe(true);
    for (const path of ["/", "/support", "/privacy", "/auth/confirm", "/email-confirmed", "/apples"]) expect(needsSession(path), path).toBe(false);
  });
});
