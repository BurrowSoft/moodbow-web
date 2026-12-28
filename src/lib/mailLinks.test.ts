// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ALL_LOCALES } from "@/i18n/routing";
import { mailPagePath } from "./mailLinks";

describe("an e-mail's link never ends on a page that isn't there", () => {
  it("the languages the site has stay as they are, English without one", () => {
    for (const page of ["gift", "news"]) {
      expect(mailPagePath(`/${page}`, ALL_LOCALES)).toBeNull();
      for (const l of ALL_LOCALES) expect(mailPagePath(`/${l}/${page}`, ALL_LOCALES), l).toBeNull();
      expect(mailPagePath(`/DE/${page}`, ALL_LOCALES)).toBeNull();
    }
  });

  it("Portuguese is pt in e-mails and /pt-br here", () => {
    expect(mailPagePath("/pt/gift", ALL_LOCALES)).toBe("/pt-br/gift");
    expect(mailPagePath("/PT/News/", ALL_LOCALES)).toBe("/pt-br/news");
    expect(mailPagePath("/pt-pt/gift", ALL_LOCALES)).toBe("/pt-br/gift");
  });

  it("a language without a page gets the English one; a country is no language", () => {
    for (const l of ["ja", "nl", "fil", "zh-hant-tw", "en-gb"]) expect(mailPagePath(`/${l}/gift`, ALL_LOCALES), l).toBe("/gift");
    expect(mailPagePath("/de-at/news", ALL_LOCALES)).toBe("/de/news");
    expect(mailPagePath("/de/gift", ["en"])).toBe("/gift");
    expect(mailPagePath("/pt-br/gift", ["en"])).toBe("/gift");
  });

  it("nothing else is touched", () => {
    for (const p of ["/", "/ja", "/app/news", "/app/gift", "/help/gift", "/ja/gifts", "/ja/gift/more", "/gift/ja", "/ja/help"]) expect(mailPagePath(p, ALL_LOCALES), p).toBeNull();
  });
});
