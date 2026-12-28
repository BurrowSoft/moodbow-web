// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { offeredLocales } from "./i18n/routing";

// German, once offered (de-offered-live): every way a browser says German lands on /de. This runs against the REAL
// routing and next-intl middleware, with the Accept-Language header exactly as given (a browser in an e2e test sends
// its own from its locale, so the header lists live here). Italian lands on /it the same way; Dutch, which the site
// doesn't have, never redirects.
vi.mock("./lib/sitemapPages", () => ({ isHiddenPage: () => false, pagePath: (p: string) => p }));
vi.mock("./lib/supabase/proxy", () => ({
  needsSession: () => false,
  refreshSession: async () => ({ cookies: [], signedOut: null, outage: false }),
  actionWithoutSession: () => false,
  authCookieNames: () => [],
  authCookieUid: () => null,
  signedInOnly: () => false,
  WIPE_COOKIE: "mb_wipe",
  WIPE_COOKIE_OPTIONS: {},
}));
const { default: proxy } = await import("./proxy");

// A first visit to the home page: no cookie, a page load.
const home = (acceptLanguage: string) =>
  proxy(new NextRequest("https://www.moodbow.com/", { headers: { "accept-language": acceptLanguage, "sec-fetch-dest": "document" } }));
const target = (res: Response) => {
  const location = res.headers.get("location");
  return location ? new URL(location).pathname : null;
};

describe("a German or an Italian browser at / (de-offered-live, it-offered-live)", () => {
  it("both are offered here", () => {
    expect(offeredLocales()).toContain("de");
    expect(offeredLocales()).toContain("it");
  });

  for (const header of ["de", "de-DE", "de-AT", "de-CH", "de-AT,de;q=0.9", "nl, de-DE;q=0.8, en;q=0.5"]) {
    it(`Accept-Language "${header}": to /de`, async () => {
      expect(target(await home(header))).toBe("/de");
    });
  }

  for (const header of ["it", "it-IT,it;q=0.9", "it-CH, it;q=0.9, en;q=0.5"]) {
    it(`Accept-Language "${header}": to /it`, async () => {
      expect(target(await home(header))).toBe("/it");
    });
  }

  it("English ranked above German stays English; Dutch (a language the site doesn't have) stays English", async () => {
    expect(target(await home("en-US,en;q=0.9,de;q=0.8"))).toBeNull();
    expect(target(await home("nl-NL,nl;q=0.9"))).toBeNull();
  });
});
