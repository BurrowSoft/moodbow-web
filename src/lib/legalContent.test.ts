// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_LOCALES, routing } from "@/i18n/routing";
import messages from "@/messages/en.json";
import thMessages from "@/messages/th.json";
import { conditionMet, type ConditionId } from "./conditions";
import { applyNoticeDate, applyPending, COMING_POLICY, comingPolicyMet, isPendingMet, labelledTables, legalDate, legalLocale, legalSource, needsNoticeDate, pendingIds, renderLegal, scrollableTables, SECTION_IDS, sectionIds, todos, type LegalSlug } from "./legalContent";
import { BACKUP_RETENTION_DAYS } from "./site";

const PAGES: { slug: LegalSlug; gate: ConditionId }[] = [
  { slug: "privacy", gate: "privacy-text-approved" },
  { slug: "terms", gate: "terms-text-approved" },
  { slug: "consumer-health-data", gate: "consumer-health-data-approved" },
];

describe("Spanish, page by page, behind its approval", () => {
  it("privacy and terms: Spanish once approved, or as a draft on a test build; English on Production until then", () => {
    for (const slug of ["privacy", "terms"] as const) {
      expect(legalLocale("es", slug, () => "live")).toBe("es");
      expect(legalLocale("es", slug, () => "draft")).toBe("es");
      expect(legalLocale("es", slug, () => "hidden")).toBe("en");
    }
  });
  it("Consumer Health Data stays English, approved or not", () => {
    expect(legalLocale("es", "consumer-health-data", () => "live")).toBe("en");
  });
  it("other languages aren't touched by it", () => {
    for (const locale of ["fr", "pt-br", "de", "it", "th"]) expect(legalLocale(locale, "privacy", () => "live")).toBe("en");
  });
  it("on in Production since Vitor's word (20 Nov): /es shows the Spanish privacy policy and terms", () => {
    expect(conditionMet("legal-es-approved")).toBe(true);
    for (const slug of ["privacy", "terms"] as const) expect(legalLocale("es", slug)).toBe("es");
  });
});

describe("legal content files", () => {
  it("exist for every locale's text language; never a silent fallback", () => {
    for (const locale of [...routing.locales, ...ALL_LOCALES]) {
      for (const { slug } of PAGES) expect(() => legalSource(slug, legalLocale(locale, slug)), `${locale}/${slug}`).not.toThrow();
    }
    expect(() => legalSource("privacy", "xx")).toThrow("Missing legal text: content/legal/xx/privacy.md");
  });

  it("Thai pages show the English text, said so on the page (legalEnglishOnly, 1.1 F)", () => {
    expect(legalLocale("en", "privacy")).toBe("en");
    expect(legalLocale("th", "privacy")).toBe("en");
    expect(messages.legal.legalEnglishOnly).toBe("This page is available in English.");
    expect(thMessages.legal.legalEnglishOnly).toBe("หน้านี้มีให้อ่านเป็นภาษาอังกฤษ");
  });

  it("every {pending:id} maps to a condition", () => {
    for (const locale of routing.locales) {
      for (const { slug } of PAGES) {
        for (const id of pendingIds(legalSource(slug, legalLocale(locale, slug)))) expect(() => isPendingMet(id), `${slug}: ${id}`).not.toThrow();
      }
    }
  });

  // The guard: flipping a legal page live with unconfirmed facts fails here.
  it("a live page has no ⏳ / [VITOR] left, and privacy's backup retention is confirmed", () => {
    for (const locale of routing.locales) {
      for (const { slug, gate } of PAGES) {
        if (!conditionMet(gate)) continue;
        const source = legalSource(slug, legalLocale(locale, slug));
        expect(todos(source), `${locale}/${slug}`).toEqual([]);
        if (slug === "privacy") expect(conditionMet("backup-retention"), "backup-retention must be met first").toBe(true);
      }
    }
  });

  // The legal texts describe these as available today, unconditioned
  // (decisions 40 + 69: real people only arrive after M7 + M8), so neither
  // page may go live before them (Code Reviewer, #9). The app lock is not a
  // prerequisite: its clause is wrapped in {pending:app_app_lock}, met once
  // the app build people have includes it (decisions 188, 212).
  it("a live legal page needs delete account, export and Get help now live first", () => {
    for (const { slug, gate } of PAGES) {
      if (!conditionMet(gate)) continue;
      for (const prerequisite of ["delete-account-live", "export-live", "help-now-live"] as const) {
        expect(conditionMet(prerequisite), `${slug} needs ${prerequisite}`).toBe(true);
      }
    }
  });

  // Text = enforcement (decision 84): the policy's backup window is the
  // number the account-deletion page uses.
  it("the privacy policy's backup days match BACKUP_RETENTION_DAYS", () => {
    for (const locale of routing.locales) {
      const days = legalSource("privacy", legalLocale(locale, "privacy")).match(/\{pending:backup_retention\}(\d+)\{\/pending\}/)?.[1];
      expect(Number(days), locale).toBe(BACKUP_RETENTION_DAYS);
    }
  });

  // Decision 216: Vitor's anonymous-start paragraph goes live only with the
  // app release that starts without an email (anon-start-live).
  it("the 'without an email' paragraph shows only once anon-start-live is met", () => {
    const source = legalSource("privacy", "en");
    const heading = "Using Moodbow without an email:";
    const met = (on: boolean) => (id: string) => (id === "anon_start_live" ? on : isPendingMet(id));
    // The names are wrapped so they never hyphenate (wholeNames); the words are the same.
    const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("");
    // null: an undated What changed block (it shows with ai-live); the day isn't what's tested here.
    expect(words(renderLegal(source, met(false), null).html)).not.toContain(heading);
    expect(words(renderLegal(source, met(true), null).html).split(heading)).toHaveLength(2);
    expect(words(renderLegal(source, undefined, null).html).includes(heading)).toBe(conditionMet("anon-start-live"));
  });

  it("a journal with no email: the policy says it can be lost and can't be returned, only once that start is live", () => {
    const source = readFileSync(path.join(process.cwd(), "content/legal/en/privacy.md"), "utf8");
    const met = (on: boolean) => (id: string) => (id === "anon_start_live" ? on : isPendingMet(id));
    expect(renderLegal(source, met(true), null).html).toContain("sign-in can open your journal");
    expect(renderLegal(source, met(false), null).html).not.toContain("sign-in can open your journal");
  });

  it("todos() finds every kind of to-confirm mark, but not in editor comments", () => {
    expect(todos("a ⏳(check X) b ⏳[90] c [VITOR] d ⏳ e")).toEqual(["⏳(check X)", "⏳[90]", "[VITOR]", "⏳"]);
    expect(todos("<!-- ⏳ and [VITOR] mark facts -->\nclean text")).toEqual([]);
  });

  it("the current drafts have no to-confirm marks left (UX decision 67)", () => {
    for (const { slug } of PAGES) expect(todos(legalSource(slug, "en")), slug).toEqual([]);
  });
});

describe("applyPending", () => {
  it("removes unmet blocks and keeps met ones, inline or block", () => {
    const src = "a {pending:x}X{/pending} b {pending:y}Y{/pending} c";
    expect(applyPending(src, (id) => id === "y")).toEqual({ text: "a  b Y c", hidden: [{ id: "x", text: "X" }] });
  });

  // A Help article about a feature in the app OR on the web (UX 2026-11-04).
  it("{pending:a|b} shows when either is met, and goes only when neither is", () => {
    const src = "x {pending:app_y|web_y}Y {pending:z}Z{/pending}{/pending} w";
    expect(applyPending(src, (id) => id === "app_y" || id === "z").text).toBe("x Y Z w");
    expect(applyPending(src, (id) => id === "web_y").text).toBe("x Y  w");
    expect(applyPending(src, () => false)).toEqual({ text: "x  w", hidden: [{ id: "z", text: "Z" }, { id: "app_y|web_y", text: "Y" }] });
    // The ids named, each alternative on its own (so each is checked as a condition).
    expect(pendingIds(src)).toEqual(["app_y", "web_y", "z"]);
  });

  // Text a flip retires (UX 2026-11-30: Moodbow AI Lite when the AI plans go on): the old and the new
  // turn over on the same flag, never both and never neither.
  it("{pending:!x} shows only while x is unmet; it pairs with {pending:x}", () => {
    const src = "a {pending:x}NEW{/pending}{pending:!x}OLD{/pending} b";
    expect(applyPending(src, () => false).text).toBe("a OLD b");
    expect(applyPending(src, (id) => id === "x").text).toBe("a NEW b");
    expect(applyPending(src, (id) => id === "x").hidden).toEqual([{ id: "!x", text: "OLD" }]);
    // In an "a|b" block too, and nested: the condition named is the bare id.
    const mixed = "{pending:y|!x}M{/pending}";
    expect(applyPending(mixed, () => false).text).toBe("M");
    expect(applyPending(mixed, (id) => id === "x").text).toBe("");
    expect(applyPending(mixed, (id) => id === "x" || id === "y").text).toBe("M");
    expect(pendingIds(src + mixed)).toEqual(["x", "x", "y", "x"]);
  });

  it("whole paragraphs: the blank line goes with the block, so the text reads the same as before either way", () => {
    const article = (met: boolean) => applyPending("intro\n\n{pending:p}NEW\n\n{/pending}{pending:!p}OLD\n\n{/pending}rest", (id) => (id === "p" ? met : true)).text;
    expect(article(false)).toBe("intro\n\nOLD\n\nrest");
    expect(article(true)).toBe("intro\n\nNEW\n\nrest");
  });

  it("an unmet block filling a whole line removes the line (tables stay tables)", () => {
    const table = "| A | B |\n|---|---|\n| 1 | 2 |\n{pending:x}| 3 | 4 |{/pending}\n| 5 | 6 |\n";
    expect(applyPending(table, () => false).text).toBe("| A | B |\n|---|---|\n| 1 | 2 |\n| 5 | 6 |\n");
    expect(applyPending("a {pending:x}X{/pending}\nb", () => false).text).toBe("a \nb");
    // A hidden list item leaves one continuous list.
    const list = "- one\n{pending:x}- two{/pending}\n- three\n";
    expect(applyPending(list, () => false).text).toBe("- one\n- three\n");
    expect(renderLegal(`## T\n${list}`, () => false).html.match(/<ul>/g)).toHaveLength(1);
  });

  it("handles nesting: an unmet outer hides the inner; a met outer keeps only met inners", () => {
    const src = "{pending:outer}O1 {pending:inner}I{/pending} O2{/pending}";
    expect(applyPending(src, () => false).text).toBe("");
    expect(applyPending(src, (id) => id === "outer").text).toBe("O1  O2");
    expect(applyPending(src, () => true).text).toBe("O1 I O2");
  });
});

describe("renderLegal (the real privacy text, nothing met)", () => {
  const page = renderLegal(legalSource("privacy", "en"), () => false);

  it("takes the title from the first ## line and moves sections up a level", () => {
    expect(page.title).toBe("Moodbow Privacy Policy");
    expect(page.html).not.toContain("Moodbow Privacy Policy");
    expect(page.html).toContain("<h2>The short version</h2>");
    expect(page.html).not.toContain("<h3>");
  });

  it("tables survive hidden rows: §2 keeps 5 body rows, §3 keeps 5, no literal '|' lines", () => {
    const tables = page.html.split("<table role=\"table\">").slice(1).map((t) => t.split("</table>")[0]);
    expect(tables).toHaveLength(2);
    const bodyRows = (t: string) => (t.split("<tbody role=\"rowgroup\">")[1] ?? "").match(/<tr role="row">/g)?.length ?? 0;
    expect(bodyRows(tables[0])).toBe(5);
    expect(bodyRows(tables[1])).toBe(5);
    expect(page.html.split("\n").some((line) => line.startsWith("|") || line.startsWith("<p>|"))).toBe(false);
  });

  // axe scrollable-region-focusable at 390 px (Web Tester): each table's
  // sideways scroller is a focusable region named by its section.
  it("each table scrolls in a keyboard-reachable region named by its section", () => {
    const regions = [...page.html.matchAll(/<div class="table-scroll" role="region" tabindex="0" aria-label="([^"]*)"><table role="table">/g)].map((m) => m[1]);
    expect(regions).toEqual(["2. Why we use it, and on what legal basis", "3. Who processes your data for us"]);
    expect(page.html.match(/<table role="table">/g)).toHaveLength(2);
    expect(page.html.match(/<\/table><\/div>/g)).toHaveLength(2);
  });

  it("the wrapper is markup only: taking it off gives back exactly what marked rendered", () => {
    const html = "<h2>Who &amp; why</h2>\n<p>Text</p>\n<table>\n<tr><td>1</td></tr>\n</table>\n<p>After</p>\n";
    const wrapped = scrollableTables(html);
    expect(wrapped).toContain('<div class="table-scroll" role="region" tabindex="0" aria-label="Who &amp; why"><table>');
    expect(wrapped.replace(/<div class="table-scroll"[^>]*>/g, "").replace(/<\/table><\/div>/g, "</table>")).toBe(html);
    // No section before it: a plain name.
    expect(scrollableTables("<table></table>")).toBe('<div class="table-scroll" role="region" tabindex="0" aria-label="Table"><table></table></div>');
  });

  // UX: below 30rem (480 px at 100 %) each row stacks, each cell under its column's name ("Column: value").
  it("each body cell carries its column's name, and the parts their table roles", () => {
    const labels = [...page.html.matchAll(/<td role="cell" data-label="([^"]*)">/g)].map((m) => m[1]);
    expect(labels).toEqual([...Array(5).fill(["Purpose", "Legal basis"]), ...Array(5).fill(["Provider", "What for", "Where"])].flat());
    expect(page.html.match(/<td[\s>]/g)).toHaveLength(labels.length);
    expect(page.html.match(/<th role="columnheader">/g)).toHaveLength(5);
    expect(page.html.match(/<th[\s>]/g)).toHaveLength(5);
    expect(page.html.match(/<tr role="row">/g)).toHaveLength(12);
    expect(page.html.match(/<tr[\s>]/g)).toHaveLength(12);
  });

  // UX: layout only, not one word changes. labelledTables adds only role and data-label attributes to what renderLegal had before.
  it("the labels are markup only: the page's text is the same, in English and Spanish", () => {
    for (const language of ["en", "es"] as const) {
      const source = legalSource("privacy", language);
      const before = renderLegal(source, () => false).html.replace(/<table role="table">/g, "<table>");
      const unlabelled = before.replace(/ role="[a-z]+"| data-label="[^"]*"/g, (attr) => (attr.startsWith(' role="region"') ? attr : ""));
      expect(labelledTables(unlabelled)).toBe(renderLegal(source, () => false).html);
    }
  });

  it("labelledTables: escaped header text, aligned cells, rows without a header", () => {
    const html = '<table>\n<thead>\n<tr>\n<th align="left">A &amp; <em>b</em></th>\n<th>C</th>\n</tr>\n</thead>\n<tbody><tr>\n<td align="left">x</td>\n<td><strong>y</strong></td>\n</tr>\n<tr>\n<td align="left">z</td>\n<td>w</td>\n</tr>\n</tbody></table>\n';
    expect(labelledTables(html)).toBe(
      '<table role="table">\n<thead role="rowgroup">\n<tr role="row">\n<th role="columnheader" align="left">A &amp; <em>b</em></th>\n<th role="columnheader">C</th>\n</tr>\n</thead>\n<tbody role="rowgroup"><tr role="row">\n<td role="cell" data-label="A &amp; b" align="left">x</td>\n<td role="cell" data-label="C"><strong>y</strong></td>\n</tr>\n<tr role="row">\n<td role="cell" data-label="A &amp; b" align="left">z</td>\n<td role="cell" data-label="C">w</td>\n</tr>\n</tbody></table>\n',
    );
    // No header row: roles only, no empty label.
    expect(labelledTables("<table><tbody><tr><td>1</td></tr></tbody></table>")).toBe('<table role="table"><tbody role="rowgroup"><tr role="row"><td role="cell">1</td></tr></tbody></table>');
  });

  it("renders the tables and strips the source comment", () => {
    expect(page.html).toContain("<table role=\"table\">");
    // The processor's name wrapped whole (wholeNames: 8+ letters).
    expect(page.html).toContain('<span class="whole-name">Supabase</span> (on Amazon Web Services)');
    expect(page.html).not.toContain("Source: specs/");
  });

  it("drops unmet pending blocks exactly as Production would, and lists them", () => {
    // Compared as words: the names are wrapped in spans so they never hyphenate (wholeNames).
    const words = page.html.split('<span class="whole-name">').join("").split("</span>").join("");
    expect(words).toContain("Anthropic");
    expect(words).not.toContain("Google Play, Apple App Store");
    expect(words).not.toContain("What Moodbow remembers");
    expect(page.html).not.toContain("{pending");
    // Plus's lines show with the web's or the app's Plus (legal/app-plus), so their blocks are "plus|app_plus".
    expect(page.hidden.map((h) => h.id)).toEqual(expect.arrayContaining(["plus|app_plus", "ai_memory", "backup_retention", "app_app_lock", "app_share_cards"]));
  });

  it("highlights facts still to confirm (if any come back)", () => {
    expect(renderLegal("## T\nSee ⏳[90] days.", () => false).html).toContain('<mark class="legal-todo">⏳[90]</mark>');
  });

  it("terms: AI and credit sections stay out until live", () => {
    const terms = renderLegal(legalSource("terms", "en"), () => false);
    expect(terms.title).toBe("Moodbow Terms of Use");
    expect(terms.html).not.toContain("AI features");
    expect(terms.html).not.toContain("AI credits");
    expect(terms.html).toContain("<strong>not</strong> medical care");
  });

  // The 1.4.0 legal pack, G1: the Plus terms show only with plus, the Christmas offer only with
  // offer-live as well, and the free journal no longer promises charts (Insights is Plus).
  it("terms: the Moodbow Plus section only with plus, its Christmas offer only with offer-live too", () => {
    const source = legalSource("terms", "en");
    const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("");
    const off = words(renderLegal(source, () => false).html);
    const plus = words(renderLegal(source, (id) => id === "plus").html);
    const offer = words(renderLegal(source, (id) => id === "plus" || id === "offer_live").html);
    expect(off).not.toContain("Moodbow Plus");
    expect(off).toContain("The journal (writing, check-ins, the timeline, help and export) is free.");
    expect(plus).toContain("<strong>The free week.</strong>");
    expect(plus).toContain("<strong>Refunds.</strong>");
    expect(plus).not.toContain("The Christmas offer");
    expect(offer).toContain("<strong>The Christmas offer.</strong>");
  });
});

describe("section ids (anchors such as /privacy#processors)", () => {
  const expected = ["summary", "collect", "legal-basis", "processors", "ai", "retention", "rights", "security", "age", "changes", "contact"];

  it("the map holds exactly these ids, none twice", () => {
    expect(Object.values(SECTION_IDS.privacy ?? {}).sort()).toEqual([...expected].sort());
  });
  const h2s = (html: string) => [...html.matchAll(/<h2([^>]*)>/g)].map((m) => /id="([^"]+)"/.exec(m[1])?.[1] ?? null);

  for (const locale of ["en", "es"]) {
    for (const [name, met] of [["nothing met", () => false], ["everything met", () => true]] as const) {
      it(`${locale}, ${name}: every section has its id, in order, the same in every language`, () => {
        const { html } = renderLegal(legalSource("privacy", locale), met, null);
        expect(h2s(sectionIds(html, "privacy"))).toEqual(expected);
      });
    }
  }

  it("names the sections App Review is pointed at", () => {
    const html = sectionIds(renderLegal(legalSource("privacy", "en"), () => false).html, "privacy");
    expect(html).toContain('<h2 id="processors">3. Who processes your data for us</h2>');
    expect(html).toContain('<h2 id="collect">1. What we collect</h2>');
    expect(html).toContain('<h2 id="ai">4. AI features</h2>');
    expect(html).toContain('<h2 id="contact">10. Contact</h2>');
    const es = sectionIds(renderLegal(legalSource("privacy", "es"), () => false).html, "privacy");
    expect(es).toContain('<h2 id="processors">3. Quién trata tus datos para nosotros</h2>');
    expect(es).toContain('<h2 id="ai">4. Funciones de IA</h2>');
    expect(es).toContain('<h2 id="contact">10. Contacto</h2>');
  });

  it("is markup only, and leaves a page without ids alone", () => {
    const { html } = renderLegal(legalSource("privacy", "en"), () => false);
    expect(sectionIds(html, "privacy").replace(/<h2 id="[^"]+">/g, "<h2>")).toBe(html);
    const terms = renderLegal(legalSource("terms", "en"), () => false).html;
    expect(sectionIds(terms, "terms")).toBe(terms);
  });
});

// #378: the What changed block names the day from the notice id, the same day Today's card and
// /privacy/next give, or no day at all for an undated notice. Never a typed date that could drift.
describe("the What changed block's date", () => {
  // The notes on news by email, on the newest app and on the saved game have no switch, so they always show. They have their own tests below and are
  // left out here.
  const source = legalSource("privacy", "en")
    .replace(/^\*\*What changed on 30 December 2026:\*\* the words you add to a check-in.*\r?\n\r?\n/m, "")
    .replace(/^\*\*What changed on 29 December 2026:\*\* we may email you news.*\r?\n\r?\n/m, "")
    .replace(/^\*\*What changed on .+?:\*\* your progress in the pet adventure.*\r?\n\r?\n/m, "");
  // The AI notice (UX, 23 Nov): What changed is the AI one now, and shows with ai-live (Plus's went with it).
  // The release's notes have their own day in the text and their own tests below, so they're left out here.
  const LATER = ["bo_tone_live", "app_pet_room", "app_bo_pictures", "entry_pictures_live", "letter_pictures_live", "app_my_year", "app_paw_extras", "paw_shop_live"];
  const earlier = (id: string) => !LATER.includes(id) && isPendingMet(id);
  const aiMet = (id: string) => id === "ai_live" || earlier(id);
  const aiUnmet = (id: string) => id !== "ai_live" && earlier(id);
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("");
  const markers = /\{\/?(?:dated|undated|notice_date)\}/;

  it("names the notice's day, or reads without one, and leaves no marker", () => {
    const dated = words(renderLegal(source, aiMet, legalDate("2026-12-01", "en")).html);
    const undated = words(renderLegal(source, aiMet, null).html);
    expect(dated).toContain("<strong>What changed on 1 December 2026:</strong> Moodbow now offers optional AI features: reflections on your entries and a weekly report.");
    expect(undated).toContain("<strong>What changed:</strong> Moodbow now offers optional AI features: reflections on your entries and a weekly report.");
    expect(dated).not.toMatch(markers);
    expect(undated).not.toMatch(markers);
    // Plus's What changed is gone. With the come-back count off, the AI one is the only one; with it
    // on (UX, 21 Dec), the count's own two come first, newest first (the totals, UX, 25 Dec, then the
    // come-back one), each with its day written in the text, and the AI one keeps the notice's day.
    expect(dated).not.toContain("you can now subscribe to Moodbow Plus");
    const at = (met: (id: string) => boolean) => words(renderLegal(source, met, legalDate("2026-12-01", "en")).html);
    // The 2.2 save-chat block is left out here (its own test is below).
    const aiOnly = at((id) => id !== "comeback_count_live" && id !== "app_save_chat" && aiMet(id));
    const both = at((id) => id !== "app_save_chat" && (id === "comeback_count_live" || aiMet(id)));
    expect(aiOnly.split("What changed")).toHaveLength(2);
    expect(both.split("What changed")).toHaveLength(4);
    expect(both).toMatch(/<strong>What changed on \d{1,2} [A-Z][a-z]+ \d{4}:<\/strong> we now describe the totals we look at \(§1\)/);
    expect(both).toMatch(/<strong>What changed on \d{1,2} [A-Z][a-z]+ \d{4}:<\/strong> we added counts of who comes back \(§1\)\./);
    expect(both).toContain("<strong>What changed on 1 December 2026:</strong> Moodbow now offers optional AI features");
    expect(both.indexOf("we now describe the totals we look at")).toBeLessThan(both.indexOf("we added counts of who comes back"));
    expect(both.indexOf("we added counts of who comes back")).toBeLessThan(both.indexOf("Moodbow now offers optional AI features"));
  });

  it("is looked up only where the block shows, and can't render without its date", () => {
    expect(needsNoticeDate(source, aiMet)).toBe(true);
    expect(needsNoticeDate(source, aiUnmet)).toBe(false);
    expect(needsNoticeDate(source)).toBe(conditionMet("ai-live"));
    expect(() => renderLegal(source, aiMet)).toThrow(/notice date/);
    expect(words(renderLegal(source, aiUnmet).html)).not.toContain("Moodbow now offers optional AI features");
    // The come-back block has its day in the text, so it never needs the notice's date.
    expect(needsNoticeDate(source, (id) => id === "comeback_count_live" || aiUnmet(id))).toBe(false);
    expect(words(renderLegal(source, (id) => id !== "comeback_count_live" && id !== "app_save_chat" && aiUnmet(id)).html)).not.toContain("What changed");
  });

  // 2.2 (d): the save-chat block has its own day in its text, written on store day, never the
  // notice's {notice_date} (that is the AI notice's day, one per page).
  it("the save-chat block shows exactly when app_save_chat is met, with its own day, never the notice's", () => {
    const line = "chat with your pet to your journal (§4).";
    const others = (id: string) => id !== "comeback_count_live" && aiUnmet(id);
    const saveOn = (id: string) => id === "app_save_chat" || others(id);
    const saveOff = (id: string) => id !== "app_save_chat" && others(id);
    const on = words(renderLegal(source, saveOn).html);
    const off = words(renderLegal(source, saveOff).html);
    expect(on.split("What changed")).toHaveLength(2);
    expect(on).toMatch(/<strong>What changed on (?:\d{1,2} [A-Z][a-z]+ \d{4}|<mark class="legal-todo">⏳\(day 2\.2 goes live\)<\/mark>):<\/strong> you can now save a day/);
    expect(on).toContain(line);
    expect(off).not.toContain(line);
    expect(off).not.toContain("What changed");
    // Its day is in the source line itself: no notice date is looked up for it, and no marker.
    expect(needsNoticeDate(source, saveOn)).toBe(false);
    const block = source.split(/\r?\n/).filter((l) => l.startsWith("{pending:app_save_chat}**What changed"));
    expect(block).toHaveLength(1);
    expect(block[0]).not.toMatch(markers);
  });

  // UX, 25 Dec: the totals have the come-back count's condition: the note at the top, their paragraph in §1, and the three
  // places that name the counts (the short version, §2 and §6).
  const TOTALS = {
    en: ["we now describe the totals we look at (§1)", "<strong>Counts of how Moodbow is used:</strong>", "and to the totals-only counts in §1,", "Counting, only in totals, how many new accounts come back, how Moodbow is used and how the game is played", "in totals only, for the counts in §1"],
    es: ["ahora describimos los totales que miramos (§1)", "<strong>Recuentos de cómo se usa Moodbow:</strong>", "y a los recuentos solo de totales del §1,", "Contar, solo en totales, cuántas cuentas nuevas vuelven, cómo se usa Moodbow y cómo se juega", "solo en totales, para los recuentos del §1"],
  };
  it.each(["en", "es"] as const)("%s: the totals we look at are described in every place with the come-back count, and in none without it", (language) => {
    const text = legalSource("privacy", language);
    const on = words(renderLegal(text, (id) => id === "comeback_count_live" || aiUnmet(id)).html);
    const off = words(renderLegal(text, (id) => id !== "comeback_count_live" && aiUnmet(id)).html);
    for (const line of TOTALS[language]) {
      expect(on.split(line), line).toHaveLength(2);
      expect(off, line).not.toContain(line);
    }
  });

  // What goes to Anthropic with a message to Bo: today's sentence, and the one for the day the server sends the tone too.
  const TO_BO = {
    en: ["each message you send, with parts of your conversation, the name of the pet you chose and your language, goes to Anthropic so Bo can reply", "each message you send, with parts of your conversation, the name of the pet you chose, your language and, with Moodbow Plus, the tone you chose, goes to Anthropic so Bo can reply"],
    es: ["cada mensaje que envías, con partes de tu conversación, el nombre de la mascota que elegiste y tu idioma, va a Anthropic para que Bo pueda responder", "cada mensaje que envías, con partes de tu conversación, el nombre de la mascota que elegiste, tu idioma y, con Moodbow Plus, el tono que elegiste, va a Anthropic para que Bo pueda responder"],
  };
  it.each(["en", "es"] as const)("%s: a message to Bo goes with parts of the conversation, the pet's name and the language, and with the tone only once bo-tone-live is met", (language) => {
    const text = legalSource("privacy", language);
    const [today, withTone] = TO_BO[language];
    // Whatever else is live: nothing, or everything.
    for (const rest of [false, true]) {
      const at = (tone: boolean) => words(renderLegal(text, (id) => (id === "bo_tone_live" ? tone : id === "app_paw_extras" ? false : rest), null).html);
      expect(at(false).split(today), `${rest}`).toHaveLength(2);
      expect(at(false), `${rest}`).not.toContain(withTone);
      expect(at(true).split(withTone), `${rest}`).toHaveLength(2);
      expect(at(true), `${rest}`).not.toContain(today);
    }
    // As it is today, but for app_paw_extras: with it the sentence is another one (its own test is below).
    expect(words(renderLegal(text, (id) => id !== "app_paw_extras" && isPendingMet(id), null).html)).toContain(conditionMet("bo-tone-live") ? withTone : today);
  });

  it("writes the day as the legal text writes dates, in the text's own language", () => {
    expect(legalDate("2026-12-01", "en")).toBe("1 December 2026");
    expect(legalDate("2026-12-01", "es")).toBe("1 de diciembre de 2026");
  });

  it("the Spanish block names the same day, in Spanish, or none", () => {
    const es = legalSource("privacy", "es");
    expect(words(renderLegal(es, aiMet, legalDate("2026-12-01", "es")).html)).toContain("<strong>Qué ha cambiado el 1 de diciembre de 2026:</strong> Moodbow ahora ofrece funciones de IA opcionales: reflexiones sobre tus entradas y un informe semanal.");
    expect(words(renderLegal(es, aiMet, null).html)).toContain("<strong>Qué ha cambiado:</strong> Moodbow ahora ofrece funciones de IA opcionales: reflexiones sobre tus entradas y un informe semanal.");
    expect(needsNoticeDate(es, aiUnmet)).toBe(false);
  });

  it("the coming policy (what the notice's /privacy/next shows) is the AI one: COMING_POLICY", () => {
    expect(COMING_POLICY).toEqual(["ai_live"]);
    const coming = words(renderLegal(source, comingPolicyMet, legalDate("2026-12-01", "en")).html);
    expect(coming).toContain("<strong>What changed on 1 December 2026:</strong> Moodbow now offers optional AI features");
    expect(coming).toContain("withdraw your AI consent");
    expect(coming).toContain("Our Terms also gain a short section on these features.");
  });

  it("dated and undated blocks; a stray marker is an error, not text", () => {
    const text = "Changed{dated} on {notice_date}{/dated}{undated}, soon{/undated}.";
    expect(applyNoticeDate(text, "2 May 2027")).toBe("Changed on 2 May 2027.");
    expect(applyNoticeDate(text, null)).toBe("Changed, soon.");
    expect(() => applyNoticeDate("On {notice_date}.", "2 May 2027")).toThrow();
    expect(() => applyNoticeDate("Open {dated} block.", "2 May 2027")).toThrow();
  });
});

// The 1.4.0 legal pack (specs/legal-pack-1.4.md, G1c/G3/G4/G5): each line only once its feature is out on the web or in
// the app ("web|app" gates), and Stripe's billing country with Plus.
describe("the 1.4.0 privacy lines", () => {
  const source = legalSource("privacy", "en");
  const IDS = ["routine_live", "app_routine", "trusted_share_live", "app_trusted_share", "app_voice"];
  // As text: the name spans out, and the renderer's &#39; back to an apostrophe.
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");
  // Without the 1.4.0 lines and without Plus (the web's or, since group 5, the app's). Undated (null):
  // with ai-live met, the AI What changed block shows here too, and only these lines are checked.
  const without = words(renderLegal(source, (id) => !IDS.includes(id) && id !== "plus" && id !== "app_plus" && isPendingMet(id), null).html);
  const appOnly = words(renderLegal(source, (id) => ["app_routine", "app_trusted_share", "app_voice", "plus"].includes(id) || isPendingMet(id), null).html);

  it("show with their feature on either client, and not before", () => {
    for (const line of ["<strong>Your routine:</strong>", "<strong>Weeks you share:</strong>", "Sharing a summary of your week with someone you choose", "<strong>Speaking instead of typing (app):</strong>"]) {
      expect(without, line).not.toContain(line);
      expect(appOnly, line).toContain(line);
    }
  });

  it("say what the code does: the link keeps a one-way code, a voice entry no recording, Stripe the billing country", () => {
    expect(appOnly).toContain("We keep only a one-way code made from the link's key, so we can't rebuild the link.");
    expect(appOnly).toContain("Moodbow makes no recording, keeps no audio and sends none anywhere.");
    expect(appOnly).toContain("Stripe receives your card details, your email address to send receipts and, where the card form asks for them, your billing country and postcode, to take the payment");
    expect(appOnly).not.toContain("to work out the tax");
  });
});

// The lines for the app's next features (the owner's OK, 25 and 26 Dec): each new piece shows only with its own condition, in
// English and Spanish, whatever else is live. Each is checked with the words around it, so a piece in the wrong place fails too.
describe("the privacy lines that wait for their feature", () => {
  // As text: the name spans out, and the renderer's &#39; back to an apostrophe.
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");

  // on: with the condition; off: what stands there without it, where that's one fixed sentence.
  const PIECES: Record<"en" | "es", { id: "app_pet_room" | "app_bo_pictures" | "app_my_year"; on: string; off?: string }[]> = {
    en: [
      { id: "app_pet_room", on: "the pets you've got with paws, the colours and things you've got for them, and your paws:", off: "the pets you've got with paws, and your paws:" },
      { id: "app_pet_room", on: "the hearts you put on messages, your app store's answer about whether you're 18 or older, if it gives one, which colours and things your pets have on" },
      { id: "app_bo_pictures", on: ", the copies your phone keeps of pictures you sent Bo (§4)" },
      {
        id: "app_bo_pictures",
        on: "it goes to Anthropic for that reply only. Location and other hidden details are removed before it's sent. We don't keep the picture on our servers; your conversation only shows that a message had one. In the app, the phone you sent it from keeps its own copy, so you can still see it in the chat.",
        off: "it goes to Anthropic for that reply only. We don't keep the picture; your conversation only shows that a message had one.",
      },
      { id: "app_bo_pictures", on: "Signing out doesn't delete it, but the app shows it only to your account." },
      { id: "app_my_year", on: "<strong>Your goals for the year (such as My 2027):</strong> the goals you pick (your words, a colour, when each one fits, the day you made it and the day you reached it), the days you tap" },
      { id: "app_my_year", on: "If you let a goal go, it's deleted together with its days. Everything is deleted when you delete your account." },
    ],
    es: [
      { id: "app_pet_room", on: "las mascotas que conseguiste con patas, los colores y las cosas que conseguiste para ellas, y tus patas:", off: "las mascotas que conseguiste con patas, y tus patas:" },
      { id: "app_pet_room", on: "los corazones que pones en los mensajes, la respuesta de tu tienda de apps sobre si tienes 18 años o más, si la da, qué colores y cosas llevan tus mascotas" },
      { id: "app_bo_pictures", on: ", las copias que tu teléfono guarda de las fotos que enviaste a Bo (§4)" },
      {
        id: "app_bo_pictures",
        on: "va a Anthropic solo para esa respuesta. La ubicación y otros datos ocultos se quitan antes de enviarla. No guardamos la foto en nuestros servidores; tu conversación solo muestra que un mensaje tenía una. En la app, el teléfono desde el que la enviaste guarda su propia copia, para que puedas seguir viéndola en el chat.",
        off: "va a Anthropic solo para esa respuesta. No guardamos la foto; tu conversación solo muestra que un mensaje tenía una.",
      },
      { id: "app_bo_pictures", on: "Cerrar sesión no la elimina, pero la app solo la muestra a tu cuenta." },
      { id: "app_my_year", on: "<strong>Tus metas del año (como Mi 2027):</strong> las metas que eliges (tus palabras, un color, cuándo te va bien cada una, el día en que la creaste y el día en que la cumpliste), los días en que tocas «Hecho hoy»" },
      { id: "app_my_year", on: "Si dejas ir una meta, se elimina junto con sus días. Todo se elimina cuando eliminas tu cuenta." },
    ],
  };
  it.each(["en", "es"] as const)("%s: what the Room keeps, the copies of pictures sent to Bo and the goals for the year, only with their own condition", (language) => {
    const text = legalSource("privacy", language);
    for (const { id, on, off } of PIECES[language]) {
      // Whatever else is live: nothing, or everything.
      for (const rest of [false, true]) {
        const at = (met: boolean) => words(renderLegal(text, (one) => (one === id ? met : one === "app_paw_extras" ? false : rest), null).html);
        expect(at(true).split(on), `${id}, the rest ${rest}: ${on}`).toHaveLength(2);
        expect(at(false), `${id}, the rest ${rest}: ${on}`).not.toContain(on);
        if (!off) continue;
        expect(at(false).split(off), `${id}, the rest ${rest}: ${off}`).toHaveLength(2);
        expect(at(true), `${id}, the rest ${rest}: ${off}`).not.toContain(off);
      }
      // As it is today, but for app_paw_extras, which words the paws line anew.
      expect(words(renderLegal(text, (one) => one !== "app_paw_extras" && isPendingMet(one), null).html).includes(on), `today: ${on}`).toBe(isPendingMet(id));
    }
  });

  it.each([["en", "<strong>Letters to future you:</strong>", "<strong>Your goals for the year"], ["es", "<strong>Cartas para tu yo del futuro:</strong>", "<strong>Tus metas del año"]] as const)("%s: the goals stand right after the letters", (language, letters, goals) => {
    const html = words(renderLegal(legalSource("privacy", language), () => true, null).html);
    const from = html.indexOf(letters);
    expect(from).toBeGreaterThan(0);
    expect(html.indexOf("<strong>", from + 1)).toBe(html.indexOf(goals));
  });

  // Pictures in the journal: one paragraph in three versions, never two at once. Letters' never comes without entries'
  // (conditions.test).
  const PICTURES = {
    en: {
      moments: "<strong>Pictures in your moments (Moodbow Plus):</strong> If you add pictures to a moment, they're stored with your journal",
      entries: "<strong>Pictures in your entries (Moodbow Plus):</strong> If you add pictures to an entry, they're stored with your journal",
      letters: "<strong>Pictures in your entries and letters (Moodbow Plus):</strong> If you add pictures to an entry or a letter to future you, they're stored with your journal",
      gone: "When you delete a picture, its entry or your account, it disappears",
      goneLetter: "When you delete a picture, its entry, its letter or your account, it disappears",
    },
    es: {
      moments: "<strong>Fotos en tus momentos (Moodbow Plus):</strong> si añades fotos a un momento, se guardan con tu diario",
      entries: "<strong>Fotos en tus entradas (Moodbow Plus):</strong> si añades fotos a una entrada, se guardan con tu diario",
      letters: "<strong>Fotos en tus entradas y cartas (Moodbow Plus):</strong> si añades fotos a una entrada o a una carta para tu yo del futuro, se guardan con tu diario",
      gone: "Cuando eliminas una foto, su entrada o tu cuenta, desaparece",
      goneLetter: "Cuando eliminas una foto, su entrada, su carta o tu cuenta, desaparece",
    },
  };
  it.each(["en", "es"] as const)("%s: the pictures' paragraph is about moments, then entries, then entries and letters", (language) => {
    const text = legalSource("privacy", language);
    const c = PICTURES[language];
    const versions = [c.moments, c.entries, c.letters];
    const goneLines = [c.gone, c.goneLetter];
    const shows = (met?: (id: string) => boolean) => {
      const html = words(renderLegal(text, met, null).html);
      return [versions.filter((v) => html.includes(v)), goneLines.filter((g) => html.includes(g))];
    };
    // Whatever else is live: nothing but the pictures themselves, or everything.
    for (const rest of [false, true]) {
      const at = (entries: boolean, letters: boolean) =>
        shows((id) => (id === "entry_pictures_live" ? entries : id === "letter_pictures_live" ? letters : rest || id === "app_pictures"));
      expect(at(false, false), `the rest ${rest}`).toEqual([[c.moments], [c.gone]]);
      expect(at(true, false), `the rest ${rest}`).toEqual([[c.entries], [c.gone]]);
      expect(at(true, true), `the rest ${rest}`).toEqual([[c.letters], [c.goneLetter]]);
    }
    // Today, by the flags.
    const entries = conditionMet("entry-pictures-live"), letters = conditionMet("letter-pictures-live");
    expect(shows()).toEqual([[letters ? c.letters : entries ? c.entries : c.moments], [letters ? c.goneLetter : c.gone]]);
  });
});

// The health data policy said until 26 Dec that AI features were off (the owner's OK on the new text, 26 Dec).
describe("the health data policy", () => {
  const source = legalSource("consumer-health-data", "en");
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");
  const at = (met?: (id: string) => boolean) => words(renderLegal(source, met, null).html);

  it("says that the AI features exist and stay off until the person turns them on", () => {
    expect(at()).not.toContain("AI features are off today");
    expect(at().split("They stay off until you turn them on and agree to them separately.")).toHaveLength(2);
    expect(at().split("<strong>Anthropic, USA:</strong> only if you turn on the AI features.")).toHaveLength(2);
  });

  it("names the tone among what goes to Anthropic only once it goes there", () => {
    const today = "with parts of your conversation, your pet's name and your language. If you also turn on";
    const withTone = "with parts of your conversation, your pet's name, your language and, with Moodbow Plus, the tone you chose. If you also turn on";
    for (const rest of [false, true]) {
      const tone = (met: boolean) => at((id) => (id === "bo_tone_live" ? met : id === "app_paw_extras" ? false : rest));
      expect(tone(false).split(today)).toHaveLength(2);
      expect(tone(false)).not.toContain("the tone you chose");
      expect(tone(true).split(withTone)).toHaveLength(2);
      expect(tone(true)).not.toContain(today);
    }
  });

  it("names the goals for a year only once the app has them", () => {
    const line = "The goals you pick for a year, the days you tick them and the words you add.";
    for (const rest of [false, true]) {
      expect(at((id) => (id === "app_my_year" ? true : rest)).split(line)).toHaveLength(2);
      expect(at((id) => (id === "app_my_year" ? false : rest))).not.toContain(line);
    }
    expect(at().includes(line)).toBe(isPendingMet("app_my_year"));
  });

  it("its note keeps its day, and the page was last updated then or later", () => {
    const day = source.match(/^Last updated: (.+)$/m)?.[1];
    expect(source).toContain("**What changed on 26 December 2026:** this page said that AI features were off.");
    expect(Date.parse(`${day} UTC`)).toBeGreaterThanOrEqual(Date.parse("26 December 2026 UTC"));
  });
});

// News by email (UX, 29 Dec): the note, the row in §2, Resend's in §3 and the way out in §6, whatever is switched on.
describe("news by email", () => {
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");
  it.each([
    ["en", ["<strong>What changed on 29 December 2026:</strong> we may email you news about Moodbow", "Sending you news about Moodbow by email now and then", "(confirmation, password reset) and, now and then, news about Moodbow", "<strong>stop news emails:</strong> tap Unsubscribe in any of them."]],
    ["es", ["<strong>Qué ha cambiado el 29 de diciembre de 2026:</strong> de vez en cuando podemos enviarte por correo novedades de Moodbow", "Enviarte por correo novedades de Moodbow de vez en cuando", "y, de vez en cuando, de novedades de Moodbow", "<strong>dejar de recibir novedades:</strong> toca «Darse de baja»"]],
  ] as const)("%s: four places, once each, with every switch on and with none", (language, places) => {
    for (const on of [true, false]) {
      const page = words(renderLegal(legalSource("privacy", language), () => on, null).html);
      for (const place of places) expect(page.split(place).length - 1, place).toBe(1);
    }
  });
});

// What the newest app adds to the policy (UX, 30 Dec): no switch, so each part stands there once whatever is on, next to what
// it belongs to, in both languages.
describe("what the newest app adds to the policy", () => {
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");
  const times = (page: string, part: string) => page.split(part).length - 1;
  const PARTS = {
    en: {
      once: [
        "the words you add to a check-in are now also called activities, up to 20 a day (§1).",
        "<strong>Signs of crisis in what you write:</strong> when you save an entry",
        "<strong>Activities and tags:</strong> the words you add to a check-in, up to 20 a day.",
        "<strong>More than one check-in a day, your own moods and weekly goals (app):</strong> you can check in several times a day.",
        "If you put your pet or the check-in widget on your phone's home screen, the app keeps on your phone what they show.",
        "<strong>Your own reminders and templates (app):</strong> they're kept on your phone for your account and never sent to us.",
        "You can export everything we keep for you, or delete your account",
        "<strong>see and download</strong> everything we keep for you:",
      ],
      withSwitch: [
        "Never your entries, notes, moments, activities or tags.",
        "In the app you can share a single picture from an entry. It goes to another app only when you choose that.",
        "in totals per country and per day.",
        "countries with few new accounts are grouped together. For a day with fewer than 5 new accounts we don't show how many came back.",
      ],
      gone: ["up to 5 a day", "<strong>Tags:</strong>", "moments or tags", "You can export everything,", "in totals per country. We use"],
      next: [["<strong>Your journal:</strong>", "<strong>Signs of crisis in what you write:</strong>"], ["<strong>Activities and tags:</strong>", "<strong>More than one check-in a day"], ["<strong>What stays only on your device:</strong>", "<strong>Your own reminders and templates (app):</strong>"]],
    },
    es: {
      once: [
        "las palabras que añades a un registro ahora también se llaman actividades, hasta 20 al día (§1).",
        "<strong>Señales de crisis en lo que escribes:</strong> cuando guardas una entrada",
        "<strong>Actividades y etiquetas:</strong> las palabras que añades a un registro, hasta 20 al día.",
        "<strong>Más de un registro al día, tus propios estados de ánimo y metas semanales (app):</strong> puedes hacer varios registros al día.",
        "Si pones tu mascota o el widget de registro en la pantalla de inicio de tu teléfono, la app guarda en tu teléfono lo que muestran.",
        "<strong>Tus propios recordatorios y plantillas (app):</strong> se guardan en tu teléfono para tu cuenta y nunca se nos envían.",
        "Puedes exportar todo lo que guardamos para ti, o eliminar tu cuenta",
        "<strong>ver y descargar</strong> todo lo que guardamos para ti:",
      ],
      withSwitch: [
        "Nunca tus entradas, notas, momentos, actividades ni etiquetas.",
        "En la app puedes compartir una sola foto de una entrada. Solo pasa a otra app cuando tú lo eliges.",
        "en totales por país y por día.",
        "los países con pocas cuentas nuevas se agrupan. Si en un día hay menos de 5 cuentas nuevas, no mostramos cuántas volvieron.",
      ],
      gone: ["hasta 5 al día", "<strong>Etiquetas:</strong>", "momentos ni etiquetas", "Puedes exportar todo,", "en totales por país. Solo usamos"],
      next: [["<strong>Tu diario:</strong>", "<strong>Señales de crisis en lo que escribes:</strong>"], ["<strong>Actividades y etiquetas:</strong>", "<strong>Más de un registro al día"], ["<strong>Lo que se queda solo en tu dispositivo:</strong>", "<strong>Tus propios recordatorios y plantillas (app):</strong>"]],
    },
  };

  it.each(["en", "es"] as const)("%s: each part once, with every switch on and with none, and the old words nowhere", (language) => {
    const { once, withSwitch, gone } = PARTS[language];
    for (const on of [true, false]) {
      const page = words(renderLegal(legalSource("privacy", language), () => on, null).html);
      for (const part of once) expect(times(page, part), `${on}: ${part}`).toBe(1);
      for (const part of withSwitch) expect(times(page, part), `${on}: ${part}`).toBe(on ? 1 : 0);
      for (const part of gone) expect(times(page, part), `${on}: ${part}`).toBe(0);
    }
    const today = words(renderLegal(legalSource("privacy", language), undefined, null).html);
    for (const part of withSwitch) expect(times(today, part), `today: ${part}`).toBe(1);
  });

  it.each(["en", "es"] as const)("%s: the new paragraphs stand right after what they belong to", (language) => {
    const page = words(renderLegal(legalSource("privacy", language), () => false, null).html);
    // With no switch on, the next bold words after a paragraph are the new one's.
    for (const [before, after] of PARTS[language].next) {
      const from = page.indexOf(before);
      expect(from, before).toBeGreaterThan(0);
      expect(page.indexOf("<strong>", from + 1), after).toBe(page.indexOf(after));
    }
  });

  it("the health data policy names them too, once each; each page's own day is its newest note's", () => {
    for (const on of [true, false]) {
      const page = words(renderLegal(legalSource("consumer-health-data", "en"), () => on, null).html);
      for (const part of [
        "we added activities, which are the words you add to a check-in, and the names you give your own.",
        "mood, sleep, movement and stress, and their dates and times.",
        "The activities and tags you add to a check-in, and the names of activities and groups you make yourself.",
        "The names of moods you make yourself, and on how many days a week you'd like to do an activity.",
        "If you ask for a reflection on an entry whose words may suggest a crisis: a note of that with the request, without your text.",
      ]) expect(times(page, part), `${on}: ${part}`).toBe(1);
      expect(page).not.toContain("The tags you add to a check-in.");
    }
    // A switch may change only one of the two pages, so each has its own day.
    for (const slug of ["privacy", "consumer-health-data"] as const) {
      const text = legalSource(slug, "en");
      const updated = text.match(/^Last updated: (.+)$/m)?.[1];
      expect(updated, slug).toBeDefined();
      expect(text.match(/\*\*What changed on (\d{1,2} [A-Z][a-z]+ \d{4}):\*\*/)?.[1], slug).toBe(updated);
    }
  });
});

// The release's switches change the policy, so each one comes with its dated note, in both languages, and with the day of the
// newest note as the policy's own. A switch turned on without its note is red here.
describe("the release's switches and their dated notes", () => {
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");
  const NOTES: { id: string; en: string; es: string; joined?: { en: string; es: string } }[] = [
    { id: "bo_tone_live", en: "with Moodbow Plus, your pet now talks to you", es: "con Moodbow Plus, tu mascota ahora te habla" },
    { id: "app_pet_room", en: "you can now get colours and things", es: "ahora puedes conseguir colores y cosas" },
    { id: "app_bo_pictures", en: "you can now send your pet a picture", es: "ahora puedes enviar una foto a tu mascota" },
    { id: "entry_pictures_live", en: "you can now add pictures to any entry", es: "ahora puedes añadir fotos a cualquier entrada" },
    { id: "letter_pictures_live", en: "you can now add pictures to your letters", es: "ahora puedes añadir fotos a tus cartas" },
    { id: "app_my_year", en: "the app now has goals for the year", es: "la app ahora tiene metas del año" },
    { id: "app_paw_extras", en: "you can also use paws for scenarios", es: "también puedes usar patas para escenarios" },
    // Joined: how it starts when it shares its day, and so its paragraph, with the note above.
    { id: "paw_shop_live", en: "you can now buy paws in the app", es: "ahora puedes comprar patas en la app", joined: { en: "you can now also buy paws in the app", es: "ahora también puedes comprar patas en la app" } },
  ];
  const DATED = { en: /<strong>What changed on (\d{1,2} [A-Z][a-z]+ \d{4}):<\/strong>/, es: /<strong>Qué ha cambiado el (\d{1,2} de [a-z]+ de \d{4}):<\/strong>/ };
  const UPDATED = { en: "Last updated: ", es: "Última actualización: " };
  it.each(["en", "es"] as const)("%s: a note for each switch that is on, once, and none for one that is off", (language) => {
    const text = legalSource("privacy", language);
    const today = words(renderLegal(text, undefined, null).html);
    for (const note of NOTES) {
      // The first sentence of a day starts small after the colon, the next ones with a capital.
      const starts = [note[language], ...(note.joined ? [note.joined[language]] : [])];
      const said = (html: string) => starts.reduce((n, start) => n + html.toLowerCase().split(start.toLowerCase()).length - 1, 0);
      expect(said(text), `${note.id} in the file`).toBe(isPendingMet(note.id) ? 1 : 0);
      expect(said(today), `${note.id} on the page`).toBe(isPendingMet(note.id) ? 1 : 0);
      if (!isPendingMet(note.id)) continue;
      const without = words(renderLegal(text, (id) => id !== note.id && isPendingMet(id), null).html);
      expect(said(without), `${note.id} with its switch off`).toBe(0);
    }
  });

  it.each(["en", "es"] as const)("%s: the policy was last updated on the day of its newest note", (language) => {
    const today = words(renderLegal(legalSource("privacy", language), undefined, null).html);
    const newest = today.match(DATED[language])?.[1];
    expect(newest).toBeDefined();
    expect(today).toContain(`${UPDATED[language]}${newest}`);
  });
});

// Paws: what they get in the app (app_paw_extras) and buying them (paw_shop_live), each only with its own switch.
describe("paws in the terms and the policy", () => {
  const words = (html: string) => html.split('<span class="whole-name">').join("").split("</span>").join("").split("&#39;").join("'");
  const page = (slug: "privacy" | "terms" | "consumer-health-data", language: string, extras: boolean, shop: boolean, rest: boolean) =>
    words(renderLegal(legalSource(slug, language), (id) => (id === "app_paw_extras" ? extras : id === "paw_shop_live" ? shop : rest || id === "bo_tone_live" || id === "comeback_count_live" || id === "plus"), null).html);
  const times = (html: string, part: string) => html.split(part).length - 1;
  const EXTRAS = {
    en: ["what you've got with paws, such as pets, colours, things, scenarios, themes, feelings and tones, and your paws:", "your language and the tone you chose, if you have tones, goes to Anthropic so Bo can reply"],
    es: ["lo que conseguiste con patas, como mascotas, colores, cosas, escenarios, temas, emociones y tonos, y tus patas:", "tu idioma y el tono que elegiste, si tienes los tonos, va a Anthropic para que Bo pueda responder"],
  };
  const SHOP = {
    en: ["<strong>Paw purchases:</strong> if you buy paws, Google Play handles the payment", "used and kept, bought and refunded, for how much", "Payments for Moodbow Plus and paws", "Payment records kept by Stripe, Google Play or the App Store, and Google Play's records of the paws you bought, follow their own rules", "The totals of each day, such as how many packs were sold, stay"],
    es: ["<strong>Compras de patas:</strong> si compras patas, Google Play se encarga del pago", "se usan y se guardan, cuántas se compran y se reembolsan, por cuánto dinero", "Pagos de Moodbow Plus y de patas", "Los registros de pago que guardan Stripe, Google Play o el App Store, y los que guarda Google Play de las patas que compraste, siguen sus propias reglas", "Los totales de cada día, como cuántos paquetes se vendieron, se conservan"],
  };
  const TERMS = { en: ["Paws</h2>", "<strong>Buying paws.</strong>", "<strong>Refunds.</strong> Within 14 days of buying a pack"], es: ["Patas</h2>", "<strong>Comprar patas.</strong>", "<strong>Reembolsos.</strong> En los 14 días siguientes a la compra de un paquete"] };

  for (const language of ["en", "es"] as const) {
    it.each([false, true])(`${language}: each line once with its switch, and not before (the rest %s)`, (rest) => {
      for (const [extras, shop] of [[false, false], [true, false], [true, true]]) {
        const privacy = page("privacy", language, extras, shop, rest);
        for (const part of EXTRAS[language]) expect(times(privacy, part), `${extras}: ${part}`).toBe(extras ? 1 : 0);
        for (const part of SHOP[language]) expect(times(privacy, part), `${shop}: ${part}`).toBe(shop ? 1 : 0);
        const terms = page("terms", language, extras, shop, rest);
        for (const part of TERMS[language]) expect(times(terms, part), `${shop}: ${part}`).toBe(shop ? 1 : 0);
      }
    });

    it(`${language}: the paws line names bought ones only with the shop`, () => {
      const bought = language === "en" ? "one for each day you check in, the ones you bought, and the ones you've used." : "una por cada día en que haces un registro, las que compraste y las que usaste.";
      const free = language === "en" ? "one for each day you check in, and the ones you've used." : "una por cada día en que haces un registro, y las que usaste.";
      expect(times(page("privacy", language, true, true, true), bought)).toBe(1);
      expect(times(page("privacy", language, true, false, true), free)).toBe(1);
      expect(times(page("privacy", language, false, false, true), free)).toBe(1);
    });
  }

  it.each(["en", "es"] as const)("%s: what paws are used for is in the counts with either switch, said once", (language) => {
    const [alone, withShop, none] = language === "en"
      ? ["used and kept, and what they're used for; and how many accounts", "for how much, what they're used for and where in the app the shop is opened; and how many accounts", "used and kept; and how many accounts"]
      : ["se usan y se guardan, y en qué se usan; y cuántas cuentas", "por cuánto dinero, en qué se usan y desde qué parte de la app se abre la tienda; y cuántas cuentas", "se usan y se guardan; y cuántas cuentas"];
    for (const [extras, shop, now] of [[false, false, none], [true, false, alone], [true, true, withShop]] as const) {
      const privacy = page("privacy", language, extras, shop, true);
      for (const part of [none, alone, withShop]) expect(times(privacy, part), `${extras} ${shop}: ${part}`).toBe(part === now ? 1 : 0);
    }
  });

  it("the health data policy says the tone goes too, for whoever has the tones", () => {
    const line = "your pet's name, your language and the tone you chose, if you have tones. If you also turn on";
    expect(times(page("consumer-health-data", "en", true, false, true), line)).toBe(1);
    expect(times(page("consumer-health-data", "en", false, false, true), line)).toBe(0);
  });
});

// The saved game: its note, what we keep, what we count and how long, each once and in both languages.
describe("the saved game in the policy", () => {
  const LINES = {
    en: ["your progress in the pet adventure is now saved with your account (§1), so it's still there when you sign in on a new phone. We also count how the game is played, and look at it in totals only.","**The pet adventure:** when you play the game in the app, we save your progress with your account: your pets' levels, experience and stamina, the gear and potions you've found, your quests, and a level you've left open. We also keep how often you won or lost each level, the weapon types you used and, for each day, how much stamina you used, how many times you sat down to play, and how often your stamina ran out or wasn't enough, so we can make the game better. We look at these only in totals for all players. Each phone you play on gets a random number, so that progress from two phones can be joined. Your game is never sent to the AI, and it holds nothing you wrote or how you felt.","how many new accounts come back, how Moodbow is used and how the game is played |","- **Your game progress** is kept until you delete your account. The game is still an Alpha: when its Beta comes out, we delete all progress from the Alpha. The counts per day are kept for 35 days; older days are removed the next time you play."],
    es: ["tu progreso en la aventura de mascotas ahora se guarda con tu cuenta (§1), así que seguirá ahí cuando inicies sesión en un teléfono nuevo. También contamos cómo se juega, y solo lo miramos en totales.","**La aventura de mascotas:** cuando juegas en la app, guardamos tu progreso con tu cuenta: el nivel, la experiencia y el aguante de tus mascotas, el equipo y las pociones que has encontrado, tus misiones y un nivel que hayas dejado abierto. También guardamos cuántas veces ganaste o perdiste cada nivel, los tipos de arma que usaste y, por cada día, cuánto aguante usaste, cuántas veces te pusiste a jugar y cuántas veces se te acabó el aguante o no te alcanzó, para mejorar el juego. Solo miramos estos datos en totales de todos los jugadores. Cada teléfono en el que juegas recibe un número aleatorio, para poder unir el progreso de dos teléfonos. Tu partida nunca se envía a la IA, y no contiene nada de lo que escribiste ni cómo te sentías.","cuántas cuentas nuevas vuelven, cómo se usa Moodbow y cómo se juega |","- **Tu progreso en el juego** se conserva hasta que elimines tu cuenta. El juego todavía es una Alpha: cuando salga la Beta, eliminaremos todo el progreso de la Alpha. Los recuentos por día se conservan 35 días; los días anteriores se eliminan la próxima vez que juegues."],
  };
  it.each(["en", "es"] as const)("%s: says it in every place", (language) => {
    const text = legalSource("privacy", language);
    for (const line of LINES[language]) expect(text.split(line), line).toHaveLength(2);
  });
});
