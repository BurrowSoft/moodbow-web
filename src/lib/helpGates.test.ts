// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGates, gateOf } from "../../scripts/help-gates.mjs";
import { helpArticles, renderArticle } from "./helpContent";
import { gatePublished, helpArticlePublished, type HelpGate } from "./helpGates";
import gates from "./helpGates.json";
import { isPendingMet, pendingIds } from "./legalContent";
import { conditionMet } from "./conditions";

const LOCALES = Object.keys(gates);

// The on/off combinations of an article's own ids, as bit masks. Up to 8 ids: every one. Above that it is no longer
// every combination (the chat's page has 12 ids since 2.3: 4096 combinations in nine languages, half a minute): all
// off, all on and as they stand now, each as it is and with every single id and every pair of ids the other way round.
function masksOf(ids: string[]): number[] {
  const all = 1 << ids.length;
  if (ids.length <= 8) return Array.from({ length: all }, (_, mask) => mask);
  const now = ids.reduce((mask, id, i) => (isPendingMet(id) ? mask | (1 << i) : mask), 0);
  const masks = new Set<number>();
  for (const start of [0, all - 1, now]) {
    masks.add(start);
    for (let i = 0; i < ids.length; i++) for (let j = i; j < ids.length; j++) masks.add(start ^ ((1 << i) | (1 << j)));
  }
  return [...masks];
}

describe("helpGates.json (the proxy's list of published Help articles)", () => {
  it("is up to date with content/help (else: node scripts/help-gates.mjs)", () => {
    expect(buildGates(path.join(process.cwd(), "content", "help"))).toEqual(gates);
  });

  it("the combinations below: all of them up to 8 ids, at most 237 of 4096 for 12", () => {
    expect(masksOf([])).toEqual([0]);
    expect(masksOf(["a", "b", "c"])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(masksOf("abcdefgh".split(""))).toHaveLength(256);
    const many = [...new Set(pendingIds(helpArticles("en").map((a) => a.source).join("\n")))].slice(0, 12);
    expect(many).toHaveLength(12);
    const masks = masksOf(many);
    // All off, one on, two on; all on, one off, two off.
    for (const mask of [0, 1, 2048, 3, 2049, 4095, 4094, 2047, 4092, 2046]) expect(masks, `${mask}`).toContain(mask);
    expect(masks.length).toBeGreaterThanOrEqual(2 * 79);
    expect(masks.length).toBeLessThanOrEqual(3 * 79);
  });

  // Each article answers as rendering it does, in every language, with its own ids on and off. Only the wrong
  // answers are collected (an expect for each would take longer than the rendering). The counts keep it honest:
  // no language and no article left out.
  it("publishes an article exactly when renderArticle leaves something", () => {
    const wrong: string[] = [];
    let articles = 0;
    let combinations = 0;
    for (const locale of LOCALES) {
      for (const article of helpArticles(locale)) {
        const ids = [...new Set(pendingIds(article.source))];
        expect(ids.length, `${locale}/${article.slug} (bit masks)`).toBeLessThan(31);
        const gate = (gates as Record<string, Record<string, HelpGate>>)[locale][article.slug];
        articles++;
        for (const mask of masksOf(ids)) {
          const met = (id: string) => (mask & (1 << ids.indexOf(id))) !== 0;
          combinations++;
          if (gatePublished(gate, met) !== (renderArticle(article, met) !== "")) wrong.push(`${locale}/${article.slug} ${mask}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(articles).toBe(Object.values(gates).reduce((sum, slugs) => sum + Object.keys(slugs).length, 0));
    expect(articles).toBeGreaterThan(LOCALES.length * 40);
    expect(combinations).toBeGreaterThan(articles);
  }, 30_000);

  it("reads nested blocks and text of the article's own", () => {
    expect(gateOf("Hello {pending:a}A{/pending}")).toBe(true);
    expect(gateOf("<!-- note -->\n{pending:a|b}A {pending:c}C{/pending}{/pending}\n")).toEqual([{ ids: ["a", "b"], then: true }]);
    expect(gateOf("{pending:a}{pending:c}C{/pending}{/pending}")).toEqual([{ ids: ["a"], then: [{ ids: ["c"], then: true }] }]);
    expect(() => gateOf("{pending:a}A")).toThrow("unclosed");
  });

  it("{pending:!x} is published while x isn't met (an article a flip retires)", () => {
    const gate = gateOf("{pending:!x}OLD{/pending}");
    expect(gate).toEqual([{ ids: ["!x"], then: true }]);
    expect(gatePublished(gate, () => false)).toBe(true);
    expect(gatePublished(gate, (id) => id === "x")).toBe(false);
    expect(gatePublished(gateOf("{pending:y|!x}M{/pending}"), (id) => id === "x")).toBe(false);
  });

  it("answers for the live conditions: a missing slug or one not out yet is unpublished", () => {
    expect(helpArticlePublished("en", "check-ins")).toBe(true);
    expect(helpArticlePublished("es", "get-help-now")).toBe(true);
    expect(helpArticlePublished("en", "no-such-article")).toBe(false);
    // Not out yet: each AI article is published exactly when its condition is met (the AI go-live flips
    // them, UX 23 Nov), in every language.
    for (const locale of ["en", "fr"]) {
      expect(helpArticlePublished(locale, "ai-reflections"), `${locale} ai-reflections`).toBe(conditionMet("ai-live"));
      expect(helpArticlePublished(locale, "your-week"), `${locale} your-week`).toBe(conditionMet("weekly-report-live"));
    }
  });
});
