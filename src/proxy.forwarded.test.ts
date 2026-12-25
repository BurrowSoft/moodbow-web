// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, type NextResponse } from "next/server";

// An action that waited while they left its page is sent from the page they went to, and that page's server sends it on to
// one that has it, at its path in the code: POST /[locale]/app/me, with x-action-forwarded (next's action-handler.js, 16.3).
// Against the REAL next-intl middleware and the real list of pages, as on Production, with English and French; only what
// Supabase Auth answers is a stand-in.
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://staging.example.invalid");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
vi.stubEnv("NEXT_PUBLIC_SHOW_DRAFTS", "");
vi.mock("./i18n/routing", async (original) => ({
  ...(await original<typeof import("./i18n/routing")>()),
  routing: { locales: ["en", "fr"], defaultLocale: "en", localePrefix: "as-needed", localeDetection: true },
}));

const COOKIE = "sb-test-auth-token";
let refreshes = 0;
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, opts: { cookies: { getAll: () => { name: string; value: string }[]; setAll: (list: unknown[]) => void } }) => ({
    auth: {
      getUser: async () => {
        const value = opts.cookies.getAll().find((c) => c.name === COOKIE)?.value;
        if (value === "REVOKED") return { data: { user: null }, error: { code: "session_not_found", status: 403 } };
        if (value === "EXPIRED") {
          refreshes++;
          opts.cookies.setAll([{ name: COOKIE, value: "REFRESHED", options: { path: "/", httpOnly: true } }]);
        }
        return { data: { user: { id: "u" } }, error: null };
      },
    },
  }),
}));
const { default: proxy } = await import("./proxy");

beforeEach(() => {
  refreshes = 0;
});

const SITE = "https://www.moodbow.com";
// The request Next's server makes. from and page: the language and the address of the page it was sent from, as this proxy
// put them on that request.
type Forwarded = { from?: string | null; page?: string; cookie?: string | null; method?: string; without?: string };
const forwarded = (path: string, { from = "fr", page, cookie = "VALID", method = "POST", without }: Forwarded = {}) => {
  const headers = new Headers({ "next-action": "abc123", "x-action-forwarded": "1" });
  if (from) headers.set("x-moodbow-page-locale", from);
  if (page) headers.set("x-moodbow-page-path", page);
  if (cookie) headers.set("cookie", `${COOKIE}=${cookie}`);
  if (without) headers.delete(without);
  return proxy(new NextRequest(`${SITE}${path}`, { method, headers }));
};
const wentTo = (res: NextResponse) => res.headers.get("x-middleware-rewrite");
// What the page's own server is given: Next carries it as x-middleware-request-*.
const given = (res: NextResponse, header: string) => res.headers.get(`x-middleware-request-${header}`);

describe("an action sent on by Next's server reaches the page that has it", () => {
  it("both ways the address can be written, as the proxy sees them", async () => {
    for (const path of ["/[locale]/app/me", "/%5Blocale%5D/app/me"]) {
      expect(new NextRequest(`${SITE}${path}`).nextUrl.pathname).toBe(path);
      const res = await forwarded(path);
      expect(res.status, path).toBe(200);
      expect(wentTo(res), path).toBe(`${SITE}/fr/app/me`);
      expect(given(res, "next-action"), path).toBe("abc123");
      expect(given(res, "x-action-forwarded"), path).toBe("1");
    }
  });

  it("a page with an address of its own, as an entry: the rest of the path stays as Next wrote it", async () => {
    expect(wentTo(await forwarded("/[locale]/app/entries/[id]"))).toBe(`${SITE}/fr/app/entries/[id]`);
    expect(wentTo(await forwarded("/%5Blocale%5D/app/entries/%5Bid%5D"))).toBe(`${SITE}/fr/app/entries/%5Bid%5D`);
  });

  it("in the language of the page it was sent from", async () => {
    for (const locale of ["fr", "en"]) {
      const res = await forwarded("/[locale]/app/me", { from: locale });
      expect(wentTo(res)).toBe(`${SITE}/${locale}/app/me`);
      expect(given(res, "x-next-intl-locale")).toBe(locale);
      expect(given(res, "x-moodbow-page-locale")).toBe(locale);
    }
  });

  it("no language, or one this build doesn't serve: English", async () => {
    for (const from of [null, "de", "../fr"]) {
      const res = await forwarded("/[locale]/app/me", { from });
      expect(wentTo(res), String(from)).toBe(`${SITE}/en/app/me`);
      expect(given(res, "x-next-intl-locale"), String(from)).toBe("en");
    }
  });

  it("the policy and its nonce, as on any other request", async () => {
    const res = await forwarded("/[locale]/app/me");
    const nonce = res.headers.get("content-security-policy")?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(given(res, "x-nonce")).toBe(nonce);
    expect(given(res, "content-security-policy")).toBe(res.headers.get("content-security-policy"));
  });

  it("a session refreshed on the first request goes along: the second doesn't refresh it again", async () => {
    // From Today, in French, with an expired session.
    const first = await proxy(new NextRequest(`${SITE}/fr/app`, { method: "POST", headers: { "next-action": "abc123", cookie: `${COOKIE}=EXPIRED` } }));
    expect(first.cookies.get(COOKIE)?.value).toBe("REFRESHED");
    expect(refreshes).toBe(1);
    // Next sends on what the first request's page was given.
    const headers = new Headers({ "x-action-forwarded": "1" });
    first.headers.forEach((value, name) => {
      if (name.startsWith("x-middleware-request-")) headers.set(name.slice("x-middleware-request-".length), value);
    });
    const second = await proxy(new NextRequest(`${SITE}/[locale]/app/me`, { method: "POST", headers }));
    expect(wentTo(second)).toBe(`${SITE}/fr/app/me`);
    expect(given(second, "cookie")).toBe(`${COOKIE}=REFRESHED`);
    expect(refreshes).toBe(1);
  });
});

describe("the page's own checks still run on it", () => {
  it("a page that isn't out yet stays a 404", async () => {
    for (const path of ["/[locale]/app/test", "/%5Blocale%5D/app/test/x"]) {
      const res = await forwarded(path);
      expect(res.status, path).toBe(404);
      expect(wentTo(res), path).toContain("/_not-found-page");
    }
  });

  it("signed out: the answer that takes them to sign in, in their language, and the action doesn't run", async () => {
    const res = await forwarded("/[locale]/app/me", { cookie: null });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-action-redirect")).toBe("/fr/sign-in?signed_out=session;replace");
    expect(wentTo(res)).toBeNull();
  });

  it("a session ended elsewhere: the same, and its cookie goes", async () => {
    const res = await forwarded("/[locale]/app/me", { cookie: "REVOKED" });
    expect(res.headers.get("x-action-redirect")).toBe("/fr/sign-in?signed_out=session;replace");
    expect(wentTo(res)).toBeNull();
    expect(res.cookies.get(COOKIE)?.value).toBe("");
  });

  it("a path in the code that isn't a page: its address, where Next has nothing", async () => {
    expect(wentTo(await forwarded("/[locale]/no-such-page"))).toBe(`${SITE}/fr/no-such-page`);
  });
});

// So Delete knows whether they're still on the entry's page (entries/actions.ts).
describe("the page a request was sent from goes along", () => {
  const PAGE = "x-moodbow-page-path";
  const FAKE = "/app/entries/3d6f1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b";
  const sent = (path: string, headers: Record<string, string> = {}) =>
    proxy(new NextRequest(`${SITE}${path}`, { method: "POST", headers: { "next-action": "abc123", cookie: `${COOKIE}=VALID`, ...headers } }));

  it("its address as it is, without what's after the question mark", async () => {
    expect(given(await sent("/app/write"), PAGE)).toBe("/app/write");
    expect(given(await sent("/fr/app/timeline"), PAGE)).toBe("/fr/app/timeline");
    expect(given(await sent("/app/timeline/%C3%A9"), PAGE)).toBe("/app/timeline/%C3%A9");
    expect(given(await sent(`${FAKE}?from=%2Fapp%2Ftimeline`), PAGE)).toBe(FAKE);
  });

  it("never one the browser sent", async () => {
    expect(given(await sent("/app/write", { [PAGE]: FAKE }), PAGE)).toBe("/app/write");
    expect(given(await proxy(new NextRequest(`${SITE}/fr/app`, { headers: { cookie: `${COOKIE}=VALID`, [PAGE]: FAKE } })), PAGE)).toBe("/fr/app");
  });

  it("sent on by Next's server: still the page it was sent from first", async () => {
    const first = await sent("/fr/app/timeline");
    const headers = new Headers({ "x-action-forwarded": "1" });
    first.headers.forEach((value, name) => {
      if (name.startsWith("x-middleware-request-")) headers.set(name.slice("x-middleware-request-".length), value);
    });
    const second = await proxy(new NextRequest(`${SITE}/[locale]/app/entries/[id]`, { method: "POST", headers }));
    expect(wentTo(second)).toBe(`${SITE}/fr/app/entries/[id]`);
    expect(given(second, PAGE)).toBe("/fr/app/timeline");
  });

  it("each of the four signs of that counts: without one, it's this request's own address", async () => {
    const inCode = "/[locale]/app/me";
    expect(given(await forwarded(inCode, { page: FAKE }), PAGE)).toBe(FAKE);
    expect(given(await forwarded(inCode, { page: FAKE, method: "GET" }), PAGE)).toBe(inCode);
    expect(given(await forwarded(inCode, { page: FAKE, without: "next-action" }), PAGE)).toBe(inCode);
    expect(given(await forwarded(inCode, { page: FAKE, without: "x-action-forwarded" }), PAGE)).toBe(inCode);
    expect(given(await forwarded("/app/me", { page: FAKE }), PAGE)).toBe("/app/me");
  });
});

describe("anything else goes where it went before", () => {
  // No page is there: next-intl puts the language in front, and Next answers with its 404.
  const nowhere = `${SITE}/en/[locale]/app/me`;

  it("the same address without either header, or not a POST", async () => {
    expect(wentTo(await forwarded("/[locale]/app/me", { without: "x-action-forwarded" }))).toBe(nowhere);
    expect(wentTo(await forwarded("/[locale]/app/me", { without: "next-action" }))).toBe(nowhere);
    expect(wentTo(await forwarded("/[locale]/app/me", { method: "GET" }))).toBe(nowhere);
  });

  it("an address that only looks like it", async () => {
    expect(wentTo(await forwarded("/[locale]x/app/me"))).toBe(`${SITE}/en/[locale]x/app/me`);
    expect(wentTo(await forwarded("/help/[locale]/app/me"))).toBe(`${SITE}/en/help/[locale]/app/me`);
  });

  it("an ordinary address with both headers: next-intl's own answer", async () => {
    expect(wentTo(await forwarded("/app/me"))).toBe(`${SITE}/en/app/me`);
    expect(wentTo(await forwarded("/no-such-page"))).toBe(`${SITE}/en/no-such-page`);
    const french = await forwarded("/fr/app/me", { from: "en" });
    expect(wentTo(french)).toBeNull();
    expect(given(french, "x-next-intl-locale")).toBe("fr");
  });
});
