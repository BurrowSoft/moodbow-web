// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

// The 404 page renders outside [locale] (app/not-found.tsx), so the proxy passes on the address's language
// (lib/pageLocale.ts; the Web Tester, 21 Dec: a Thai visitor's 404 was English, its links unprefixed). Against the
// REAL next-intl middleware, which must carry the header on to the page as it does the nonce.
vi.mock("./i18n/routing", () => ({
  routing: { locales: ["en", "es", "th"], defaultLocale: "en", localePrefix: "as-needed", localeDetection: false },
}));
vi.mock("./lib/sitemapPages", () => ({ isHiddenPage: (p: string) => p.endsWith("/secret"), pagePath: (p: string) => p }));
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

const go = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`https://www.moodbow.com${path}`, { headers }));
// Next encodes the overridden request headers as x-middleware-request-*.
const pageLocale = (res: Response) => res.headers.get("x-middleware-request-x-moodbow-page-locale");

describe("the proxy passes on the address's language for the 404 page", () => {
  it("a served language's prefix: that language", async () => {
    expect(pageLocale(await go("/es/no-such-page"))).toBe("es");
    expect(pageLocale(await go("/th/no-such-page"))).toBe("th");
  });

  it("an upper-case prefix is sent to the lower-case address first, which then gets its language", async () => {
    const res = await go("/ES/no-such-page");
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(new URL(res.headers.get("location") ?? "", "https://www.moodbow.com").pathname).toBe("/es/no-such-page");
  });

  it("no prefix, or a language this build doesn't serve: English", async () => {
    expect(pageLocale(await go("/no-such-page"))).toBe("en");
    expect(pageLocale(await go("/xx/no-such-page"))).toBe("en");
    expect(pageLocale(await go("/fr/no-such-page"))).toBe("en");
  });

  it("never the browser's: a header sent with the request is replaced", async () => {
    expect(pageLocale(await go("/es/no-such-page", { "x-moodbow-page-locale": "th" }))).toBe("es");
    expect(pageLocale(await go("/no-such-page", { "x-moodbow-page-locale": "th" }))).toBe("en");
  });

  it("a hidden page: the 404 rewrite keeps the address's language", async () => {
    const res = await go("/es/secret");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-middleware-rewrite")).toContain("/en/_not-found-page");
    expect(pageLocale(res)).toBe("es");
  });
});
