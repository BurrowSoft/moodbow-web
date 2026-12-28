import { beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "A".repeat(43);
const NEXT = "B-_9".repeat(10) + "xyz";
const go = (address: string) => window.history.replaceState(null, "", address);
let mailToken: typeof import("./mailToken").mailToken;
beforeEach(async () => {
  vi.resetModules();
  ({ mailToken } = await import("./mailToken"));
});

describe("the token of an e-mail's link", () => {
  it("is read from after the # and stays there", () => {
    go(`/gift#${TOKEN}`);
    expect(mailToken("gift")).toBe(TOKEN);
    expect(window.location.hash).toBe(`#${TOKEN}`);
  });

  it("anything of another form is none", () => {
    for (const hash of ["", "#", "#main", `#${TOKEN}A`, `#${TOKEN.slice(1)}`, `#${TOKEN.slice(1)}%`, `#${TOKEN.slice(1)}.`]) {
      go(`/gift${hash}`);
      expect(mailToken("gift"), hash).toBeNull();
      expect(window.location.hash.length, hash).toBeLessThanOrEqual(hash.length);
    }
  });

  it("after a language link or Skip to content it's still known, and back in the address for a reload", () => {
    go(`/gift#${TOKEN}`);
    mailToken("gift");
    for (const [address, back] of [["/de/gift", "/de/gift"], ["/de/gift?x=1#main", "/de/gift?x=1"]]) {
      go(address);
      expect(mailToken("gift")).toBe(TOKEN);
      expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(`${back}#${TOKEN}`);
    }
  });

  it("each page has its own, and the newest link wins", () => {
    go(`/gift#${TOKEN}`);
    mailToken("gift");
    go("/news");
    expect(mailToken("news")).toBeNull();
    expect(window.location.hash).toBe("");
    go(`/gift#${NEXT}`);
    expect(mailToken("gift")).toBe(NEXT);
  });
});
