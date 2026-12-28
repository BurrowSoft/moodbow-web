import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { giftClaim, giftState, newsOff } from "./newsCalls";

const TOKEN = "A".repeat(43);
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const reply = (body: unknown, ok = true) => fetchMock.mockResolvedValueOnce({ ok, json: async () => body });

describe("the calls of the two e-mail pages", () => {
  it("the token goes only in the body, with no cookie and no address of the page", async () => {
    for (const [call, what] of [
      [giftState, "gift_state"],
      [giftClaim, "gift_claim"],
      [newsOff, "out"],
    ] as const) {
      reply({ state: "unknown" });
      expect(await call(TOKEN)).toBe("unknown");
      const [url, init] = fetchMock.mock.lastCall!;
      expect(String(url)).toBe("https://project.example/functions/v1/news");
      expect(init).toMatchObject({ method: "POST", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
      expect(init.headers).toEqual({ "content-type": "application/json" });
      expect(JSON.parse(init.body)).toEqual({ do: what, token: TOKEN });
    }
  });

  it("every word the server may answer, each for its own call", async () => {
    for (const state of ["open", "done", "newyear", "soon", "over", "unknown"]) {
      reply({ state });
      expect(await giftClaim(TOKEN)).toBe(state);
    }
    for (const state of ["on", "off", "unknown"]) {
      reply({ state });
      expect(await newsOff(TOKEN)).toBe(state);
    }
  });

  it("no answer: an error, another word, no JSON, no network", async () => {
    reply({ error: "rate_limited" }, false);
    expect(await giftState(TOKEN)).toBeNull();
    reply({ state: "done" }, false);
    expect(await giftState(TOKEN)).toBeNull();
    for (const body of [{ state: "off" }, { state: 1 }, {}, null, "done"]) {
      reply(body);
      expect(await giftState(TOKEN), JSON.stringify(body)).toBeNull();
    }
    fetchMock.mockResolvedValueOnce({ ok: true, json: () => Promise.reject(new SyntaxError()) });
    expect(await giftState(TOKEN)).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError());
    expect(await giftState(TOKEN)).toBeNull();
  });

  it("gives up: a look after 8 seconds, a tap after 20", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(new DOMException("", "AbortError")))));
    for (const [call, wait] of [
      [giftState, 8_000],
      [giftClaim, 20_000],
      [newsOff, 20_000],
    ] as const) {
      const over = vi.fn();
      void call(TOKEN).then(over);
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(over).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(over).toHaveBeenCalledExactlyOnceWith(null);
    }
  });
});
