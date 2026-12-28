// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

// The two pages an e-mail's buttons open: the e-mail's language is the page's, whatever the browser or an earlier visit
// says, and no language ends on "page not found". Against the real next-intl middleware.
vi.mock("./i18n/routing", () => ({
  routing: { locales: ["en", "fr", "pt-br"], defaultLocale: "en", localePrefix: "as-needed", localeDetection: true },
}));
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

const french = (path: string, cookie = "NEXT_LOCALE=fr") =>
  proxy(new NextRequest(`https://www.moodbow.com${path}`, { headers: { cookie, "accept-language": "fr-FR,fr;q=0.9", "sec-fetch-dest": "document" } }));

describe.each(["gift", "news"])("/%s from an e-mail", (page) => {
  it("an English e-mail opens the English page in a French browser", async () => {
    for (const cookie of ["NEXT_LOCALE=fr", ""]) {
      const res = await french(`/${page}`, cookie);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-rewrite")).toContain(`/en/${page}`);
    }
  });

  it("a French e-mail opens the French page in an English browser", async () => {
    const res = await french(`/fr/${page}`, "NEXT_LOCALE=en");
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite") ?? "").not.toContain("/en/");
  });

  it("pt goes to /pt-br, a language we don't have to the English page", async () => {
    for (const [from, to] of [
      [`/pt/${page}`, `/pt-br/${page}`],
      [`/ja/${page}`, `/${page}`],
    ]) {
      const res = await french(from);
      expect(res.status, from).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname, from).toBe(to);
      expect([...res.headers.keys()].some((k) => k.startsWith("content-security-policy")), from).toBe(true);
    }
  });
});
