// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POLICY_VERSIONS } from "@/lib/legalVersions";

const rpc = vi.fn();
const getSession = vi.fn();
// No client at all: a build without the Supabase env.
let noClient = false;
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => (noClient ? null : { rpc, auth: { getSession } }) }));
const { POST } = await import("./route");

const send = (body: string, origin: string | null = "https://www.moodbow.com") =>
  POST(new Request("https://www.moodbow.com/api/ai-off", { method: "POST", body, headers: { "Content-Type": "application/json", ...(origin ? { origin } : {}) } }));
const post = (over: object = {}, origin?: string | null) => send(JSON.stringify({ locale: "en", withdrawalOnly: false, ...over }), origin);

const OFF = ["update_settings", { p_ai_enabled: false }];
const withdrawal = (locale = "en") => ["record_consents", { p_items: [{ kind: "ai", version: POLICY_VERSIONS.ai, granted: false, locale }] }];
const works = { data: null, error: null };
const fails = (message: string) => ({ data: null, error: { message } });

beforeEach(() => {
  noClient = false;
  rpc.mockReset().mockResolvedValue(works);
  getSession.mockReset().mockResolvedValue({ data: { session: { access_token: "jwt" } }, error: null });
});

// Me → AI, off: a plain request, so it never waits behind a server action and arrives after the tab is closed. The same
// two steps and answers as setAiEnabled(false) (me.test.ts).
describe("POST /api/ai-off", () => {
  it("off: the setting first, then the recorded withdrawal", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([OFF, withdrawal()]);
  });

  it("another origin, none, \"null\" or a malformed one: refused (403), nothing asked or changed", async () => {
    for (const origin of ["https://evil.example", null, "null", "not a url"]) {
      const res = await post({}, origin);
      expect(res.status, String(origin)).toBe(403);
      expect(await res.json()).toEqual({ ok: false });
    }
    expect(getSession).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("no session: 401 with signed_out as JSON, never a redirect, and nothing sent to the database", async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    const res = await post();
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.json()).toEqual({ ok: false, code: "signed_out" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("the database says the session is over, on either step: signed_out too", async () => {
    rpc.mockResolvedValueOnce(fails("not_authenticated"));
    const first = await post();
    expect(first.status).toBe(401);
    expect(await first.json()).toEqual({ ok: false, code: "signed_out" });
    expect(rpc.mock.calls).toEqual([OFF]);
    rpc.mockResolvedValueOnce(works).mockResolvedValueOnce(fails("not_authenticated"));
    expect(await (await post()).json()).toEqual({ ok: false, code: "signed_out" });
  });

  it("Auth doesn't answer: a failure to try again, never a sign-out", async () => {
    getSession.mockResolvedValueOnce({ data: { session: null }, error: { name: "AuthRetryableFetchError" } });
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
    getSession.mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    expect(await (await post()).json()).toEqual({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("switching off failed: still on, and no withdrawal recorded", async () => {
    rpc.mockResolvedValueOnce(fails("boom"));
    expect(await (await post()).json()).toEqual({ ok: false, aiEnabled: true });
    expect(rpc.mock.calls).toEqual([OFF]);
  });

  it("only the withdrawal failed: off, withdrawal pending; the retry records just that (reviewer #33)", async () => {
    rpc.mockResolvedValueOnce(works).mockResolvedValueOnce(fails("boom"));
    expect(await (await post()).json()).toEqual({ ok: false, aiEnabled: false, pending: "withdrawal" });
    rpc.mockClear();
    expect(await (await post({ withdrawalOnly: true })).json()).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([withdrawal()]);
    rpc.mockResolvedValueOnce(fails("boom"));
    expect(await (await post({ withdrawalOnly: true })).json()).toEqual({ ok: false, aiEnabled: false, pending: "withdrawal" });
  });

  it("the page's language is recorded with the withdrawal, as the data knows it", async () => {
    for (const [locale, stored] of [["fr", "fr"], ["pt-br", "pt"]]) {
      rpc.mockClear();
      await post({ locale });
      expect(rpc.mock.calls, locale).toEqual([OFF, withdrawal(stored)]);
    }
  });

  it("a language that isn't served, or none: English, and the off still goes through", async () => {
    for (const locale of ["xx", "../fr", "", 7, null, undefined, ["fr"]]) {
      rpc.mockClear();
      expect(await (await post({ locale })).json(), String(locale)).toEqual({ ok: true });
      expect(rpc.mock.calls, String(locale)).toEqual([OFF, withdrawal("en")]);
    }
  });

  it("a body that isn't an object of JSON: refused, nothing changed", async () => {
    for (const body of ["", "not json", "null", "7"]) {
      const res = await send(body);
      expect(res.status, body).toBe(400);
      expect(await res.json()).toEqual({ ok: false });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("no Supabase client: a failure, as JSON", async () => {
    noClient = true;
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });
});
