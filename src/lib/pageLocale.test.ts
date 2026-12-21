import { describe, expect, it } from "vitest";
import { addressLocale, localePath } from "./pageLocale";

const LOCALES = ["en", "th", "pt-br"] as const;

describe("addressLocale: the language an address is in", () => {
  it("the first segment when it's a served language, in any case", () => {
    expect(addressLocale("/th/no-such-page", LOCALES, "en")).toBe("th");
    expect(addressLocale("/th", LOCALES, "en")).toBe("th");
    expect(addressLocale("/PT-BR/support/x", LOCALES, "en")).toBe("pt-br");
  });

  it("anything else is the default", () => {
    for (const path of ["/", "", "/no-such-page", "/xx/page", "/thx/page", "/help/th"]) expect(addressLocale(path, LOCALES, "en"), path).toBe("en");
  });
});

describe("localePath: a path in that language", () => {
  it("English unprefixed", () => {
    expect(localePath("en", "/", "en")).toBe("/");
    expect(localePath("en", "/support", "en")).toBe("/support");
  });

  it("the others under their prefix", () => {
    expect(localePath("th", "/", "en")).toBe("/th");
    expect(localePath("th", "/support", "en")).toBe("/th/support");
    expect(localePath("pt-br", "/support", "en")).toBe("/pt-br/support");
  });
});
