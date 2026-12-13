import { describe, expect, it, vi } from "vitest";

// formatPrice needs nothing from Stripe; this keeps the test pure (no SDK, no keys).
vi.mock("./stripe", () => ({}));
const { formatPrice } = await import("./prices");
const { CHECKOUT_LINE_MAX, checkoutSubmitLine } = await import("./checkoutLine");

const LOCALES = ["en", "es", "fr", "de", "pt-br", "it", "th", "vi", "id"] as const;
const load = async (l: string) => (await import(`@/messages/${l}.json`)).default;
// One currency per kind of formatting: decimals, a zero-decimal one (vnd), and a code-only dollar.
const DEALS = [
  { currency: "eur", year: 49.99, first: 24.99 },
  { currency: "vnd", year: 1199000, first: 599000 },
  { currency: "usd", year: 59.99, first: 29.99 },
];

describe("the line above Stripe Checkout's Pay button (custom_text.submit)", () => {
  it("every language, every deal: the billed amount first and in bold, under Stripe's limit, nothing that breaks its Markdown", async () => {
    for (const l of LOCALES) {
      const m = await load(l);
      for (const d of DEALS) {
        const year = formatPrice(d.year, d.currency, l);
        const first = formatPrice(d.first, d.currency, l);
        const cases = [
          { name: "trial", line: checkoutSubmitLine(l, m, { year, firstYear: null, trial: true }), lead: m.plus.priceYear.replace("{price}", year), tail: [m.plus.trialIncluded, m.plus.renews] },
          { name: "paid", line: checkoutSubmitLine(l, m, { year, firstYear: null, trial: false }), lead: m.plus.priceYear.replace("{price}", year), tail: [m.plus.renews] },
          // The offer replaces the free week (route.ts): never both, even if asked.
          { name: "offer", line: checkoutSubmitLine(l, m, { year, firstYear: first, trial: true }), lead: m.plus.offerPriceLine.replace("{offer}", first).replace("{price}", year), tail: [m.plus.renews] },
        ];
        for (const c of cases) {
          const where = `${l} ${d.currency} ${c.name}`;
          expect(c.line, where).toBe(l === "th" ? `**${c.lead}** ${c.tail.join(" ")}` : `**${c.lead}**. ${c.tail.join(" ")}`);
          expect(c.line.length, where).toBeLessThanOrEqual(CHECKOUT_LINE_MAX);
          // Only our two bold markers: no *, _, `, [ or ] from the strings or the prices.
          expect(c.line.slice(2).replace("**", ""), where).not.toMatch(/[*_`[\]]/);
          if (c.name === "offer") expect(c.line, where).not.toContain(m.plus.trialIncluded);
        }
      }
    }
  });
  it("Thai: no full stop added", async () => {
    const line = checkoutSubmitLine("th", await load("th"), { year: "฿1,790", firstYear: null, trial: true });
    expect(line.replace("฿1,790", "")).not.toContain(".");
  });
  it("Thai offer line: the native-read text (fixes-9dec N123), byte for byte", async () => {
    const line = checkoutSubmitLine("th", await load("th"), { year: formatPrice(1790, "thb", "th"), firstYear: formatPrice(890, "thb", "th"), trial: true });
    expect(line).toBe("**฿890 สำหรับปีแรก จากนั้น ฿1,790 ต่อปี** " + (await load("th")).plus.renews);
  });
});
