// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PLUS_CARD_SMALL, PLUS_CARD_TAG } from "./largeText";
import { PLUS_CARD_OFFER_SMALL, PLUS_CARD_OFFER_TAG_TEXT, PLUS_CARD_PRICE, PLUS_CARD_PRICE_TITLE, PLUS_CARD_TRIAL, PRICE_LINE, SECONDARY_LINE, TODAY_CARD_PRICE, TODAY_CARD_TRIAL } from "./priceFirst";

// A class string's font size in em of its block: text-[Nem], or Tailwind's rem steps on a 16 px root (Today's card).
const STEPS: Record<string, number> = { "text-xs": 0.75, "text-sm": 0.875, "text-base": 1 };
const size = (classes: string) => {
  const em = /(?:^|\s)text-\[([\d.]+)em\]/.exec(classes);
  if (em) return Number(em[1]);
  const step = classes.split(/\s+/).find((c) => c in STEPS);
  if (!step) throw new Error(`no font size in "${classes}"`);
  return STEPS[step];
};

// Price first (UX, 8 Dec, as the app's #371): the billed amount at least 1.3 times every trial or offer line's size, bold.
// With the free week the same class pairs carry trial first (Vitor 13 Dec): "7 days free" in the lead class, the price
// line in the minor one; the sizes and their ratio are unchanged.
describe("price first: the price is at least 1.3× the trial and offer lines, and bold", () => {
  const pairs: [string, string, string][] = [
    ["the Plus screen: the price over the trial, renewal and offer lines", PRICE_LINE, SECONDARY_LINE],
    ["Me's card: the price over the free week", PLUS_CARD_PRICE, PLUS_CARD_TRIAL],
    ["the Christmas card: its price title over the offer's tag", PLUS_CARD_PRICE_TITLE, PLUS_CARD_OFFER_TAG_TEXT],
    ["the Christmas card: its price title over its small print", PLUS_CARD_PRICE_TITLE, PLUS_CARD_OFFER_SMALL],
    ["Today's card: the price over the free week", TODAY_CARD_PRICE, TODAY_CARD_TRIAL],
  ];
  it.each(pairs)("%s", (_name, price, minor) => {
    expect(size(price) / size(minor)).toBeGreaterThanOrEqual(1.3);
    expect(price).toContain("font-semibold");
    expect(minor).not.toMatch(/\bfont-(semibold|bold|extrabold|black)\b/);
  });
  it("the sizes UX approved: 1.25 / 0.875em, 1.125 / 0.8125em, 16 / 12 px", () => {
    expect([size(PRICE_LINE), size(SECONDARY_LINE)]).toEqual([1.25, 0.875]);
    expect([size(PLUS_CARD_PRICE), size(PLUS_CARD_TRIAL), size(PLUS_CARD_PRICE_TITLE), size(PLUS_CARD_OFFER_TAG_TEXT), size(PLUS_CARD_OFFER_SMALL)]).toEqual([1.125, 0.8125, 1.125, 0.8125, 0.8125]);
    expect([size(TODAY_CARD_PRICE) * 16, size(TODAY_CARD_TRIAL) * 16]).toEqual([16, 12]);
  });
  it("the offer's tag and small print are the card's own, only smaller", () => {
    expect(PLUS_CARD_OFFER_TAG_TEXT).toBe(PLUS_CARD_TAG.replace("text-[0.875em] leading-[calc(1.25/0.875)]", "text-[0.8125em] leading-[calc(1.25/0.8125)]"));
    expect(PLUS_CARD_OFFER_SMALL).toBe(PLUS_CARD_SMALL.replace("text-[0.875em] leading-[calc(1.25/0.875)]", "text-[0.8125em] leading-[calc(1.25/0.8125)]"));
  });
});
