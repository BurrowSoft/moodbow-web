// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const has = vi.fn();
vi.mock("@/app/[locale]/app/me/safety-plan/actions", () => ({ safetyPlanHasContent: () => has() }));
const { POST } = await import("./route");

const post = (origin: string | null) => POST(new Request("https://www.moodbow.com/api/safety-plan", { method: "POST", headers: origin ? { origin } : {} }));

// Braces: what beforeEach returns is a teardown hook, and mockReset() returns the mock.
beforeEach(() => {
  has.mockReset();
});

describe("POST /api/safety-plan", () => {
  it.each([true, false])("same origin: %s, and nothing else about the plan", async (answer) => {
    has.mockResolvedValue(answer);
    const res = await post("https://www.moodbow.com");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ has: answer });
  });

  it("another origin, none, \"null\" or a malformed one: refused, and the plan isn't read", async () => {
    for (const origin of ["https://evil.example", null, "null", "not a url"]) {
      const res = await post(origin);
      expect(res.status, String(origin)).toBe(403);
      expect(await res.json()).toEqual({ has: false });
    }
    expect(has).not.toHaveBeenCalled();
  });

  it("a read that fails, or a redirect to sign in: a no, never a redirect the help card's page would follow", async () => {
    has.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in;303;" }));
    const res = await post("https://www.moodbow.com");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ has: false });
  });
});
