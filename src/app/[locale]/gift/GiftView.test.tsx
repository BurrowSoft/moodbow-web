import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GiftView, type GiftStrings } from "./GiftView";

// The page behind "Open my gift" (UX's table of states). Opening only looks; the button books, and its answer counts.
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const strings: GiftStrings = {
  gift: "GIFT", text: "TEXT", get: "GET", done: "DONE", next: "NEXT", play: "PLAY",
  newYear: "NEW YEAR", newGift: "NEW GIFT", come: "COME", over: "OVER", error: "ERROR", contact: "CONTACT",
};
const PLAY = "https://play.example/app";
const TOKEN = "A".repeat(43);
const OTHER = "B".repeat(43);
const fetchMock = vi.fn();
let calm = true;

beforeEach(() => {
  calm = true;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", () => ({ matches: calm }));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example");
  window.location.hash = `#${TOKEN}`;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const answer = (state: string) => fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ state }) });
const noAnswer = () => fetchMock.mockRejectedValueOnce(new TypeError());
const asked = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
const card = () => screen.getByTestId("gift-card");
const boxIs = () => screen.getByTestId("gift-box").dataset.box;
const opened = async (state: string) => {
  render(<GiftView strings={strings} playUrl={PLAY} />);
  await waitFor(() => expect(card()).toHaveAttribute("data-state", state));
};

type Seen = { heading: string; text: string; next: string | null; button: string; box: string };
const seen = (): Seen => ({
  heading: screen.getByTestId("gift-heading").textContent!,
  text: screen.getByTestId("gift-text").textContent!,
  next: screen.queryByTestId("gift-next")?.textContent ?? null,
  button: ["gift-book", "gift-play", "gift-contact"].filter((id) => screen.queryByTestId(id)).join(),
  box: boxIs()!,
});
const ROWS: Record<string, Seen> = {
  open: { heading: "GIFT", text: "TEXT", next: null, button: "gift-book", box: "closed" },
  done: { heading: "GIFT", text: "DONE", next: "NEXT", button: "gift-play", box: "open" },
  newyear: { heading: "NEW YEAR", text: "NEW GIFT", next: "NEXT", button: "gift-play", box: "closed" },
  soon: { heading: "NEW YEAR", text: "COME", next: null, button: "gift-play", box: "closed" },
  over: { heading: "OVER", text: "COME", next: null, button: "gift-play", box: "closed" },
  unknown: { heading: "GIFT", text: "ERROR", next: null, button: "gift-contact", box: "closed" },
};

describe("opening the page", () => {
  it.each(Object.entries(ROWS))("%s: its own row, and only a look", async (state, row) => {
    answer(state);
    await opened(state);
    expect(seen()).toEqual(row);
    expect(screen.queryByTestId("gift-error")).toBeNull();
    expect(asked()).toEqual([{ do: "gift_state", token: TOKEN }]);
  });

  it("the buttons go where they say", async () => {
    answer("done");
    await opened("done");
    expect(screen.getByTestId("gift-play")).toHaveAttribute("href", PLAY);
    cleanup();
    answer("unknown");
    await opened("unknown");
    expect(screen.getByTestId("gift-contact")).toHaveAttribute("href", "/support");
  });

  it("while it looks: the box and the heading, no words to read yet and no button", () => {
    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    render(<GiftView strings={strings} playUrl={PLAY} />);
    expect(card()).toHaveAttribute("data-state", "loading");
    expect(screen.getByTestId("gift-heading")).toHaveTextContent("GIFT");
    expect(screen.getByTestId("gift-text")).toHaveClass("invisible");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("no answer twice: the button stays, with the line under it, and a tap still counts", async () => {
    vi.useFakeTimers();
    noAnswer();
    noAnswer();
    render(<GiftView strings={strings} playUrl={PLAY} />);
    await act(async () => vi.advanceTimersByTimeAsync(2999));
    expect(card()).toHaveAttribute("data-state", "loading");
    expect(asked()).toHaveLength(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(asked()).toEqual([{ do: "gift_state", token: TOKEN }, { do: "gift_state", token: TOKEN }]);
    expect(seen()).toEqual(ROWS.open);
    expect(card()).toHaveAttribute("data-state", "open");
    expect(screen.getByTestId("gift-error")).toHaveTextContent("ERROR");
    answer("done");
    fireEvent.click(screen.getByTestId("gift-book"));
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(card()).toHaveAttribute("data-state", "done");
    expect(screen.queryByTestId("gift-error")).toBeNull();
  });

  it("no answer once: it looks again by itself and never says that anything went wrong", async () => {
    vi.useFakeTimers();
    noAnswer();
    answer("done");
    render(<GiftView strings={strings} playUrl={PLAY} />);
    await act(async () => vi.advanceTimersByTimeAsync(2999));
    expect(screen.queryByTestId("gift-error")).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(seen()).toEqual(ROWS.done);
    expect(screen.queryByTestId("gift-error")).toBeNull();
  });

  it("the token stays in the address, so a reload finds it", async () => {
    answer("open");
    await opened("open");
    expect(window.location.hash).toBe(`#${TOKEN}`);
  });
});

describe("the tap", () => {
  it.each(["done", "newyear", "soon", "over", "unknown"])("%s: the tap's answer counts, not the look's", async (state) => {
    answer("open");
    await opened("open");
    answer(state);
    fireEvent.click(screen.getByTestId("gift-book"));
    await waitFor(() => expect(card()).toHaveAttribute("data-state", state));
    expect(seen()).toEqual({ ...ROWS[state], box: state === "done" ? "opening" : "closed" });
    expect(asked()).toEqual([{ do: "gift_state", token: TOKEN }, { do: "gift_claim", token: TOKEN }]);
    // The focus moves right after the new words are there, not with them.
    await waitFor(() => expect(screen.getByTestId("gift-heading")).toHaveFocus());
  });

  it("two quick taps ask once; the button is off until the answer", async () => {
    answer("open");
    await opened("open");
    let finish = (_: unknown) => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const button = screen.getByTestId("gift-book");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(asked().filter((a) => a.do === "gift_claim")).toHaveLength(1);
    await act(async () => finish({ ok: true, json: async () => ({ state: "done" }) }));
    expect(card()).toHaveAttribute("data-state", "done");
  });

  it("no answer: the line under the button, which can be tapped again", async () => {
    answer("open");
    await opened("open");
    noAnswer();
    fireEvent.click(screen.getByTestId("gift-book"));
    expect(await screen.findByTestId("gift-error")).toHaveTextContent("ERROR");
    expect(seen()).toEqual(ROWS.open);
    expect(screen.getByTestId("gift-book")).toHaveAttribute("aria-disabled", "false");
  });

  it("the box opens first, then the words change", async () => {
    calm = false;
    answer("open");
    await opened("open");
    vi.useFakeTimers();
    answer("done");
    fireEvent.click(screen.getByTestId("gift-book"));
    await act(async () => vi.advanceTimersByTimeAsync(899));
    expect(boxIs()).toBe("opening");
    expect(card()).toHaveAttribute("data-state", "open");
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(card()).toHaveAttribute("data-state", "done");
  });
});

describe("the link", () => {
  it("another gift's link in the same tab is looked up anew", async () => {
    answer("done");
    await opened("done");
    answer("open");
    act(() => {
      window.location.hash = `#${OTHER}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() => expect(card()).toHaveAttribute("data-state", "open"));
    expect(asked().at(-1)).toEqual({ do: "gift_state", token: OTHER });
    expect(seen()).toEqual(ROWS.open);
  });

  it("Skip to content changes nothing on the page, and the token goes back into the address", async () => {
    answer("open");
    await opened("open");
    act(() => {
      window.history.replaceState(null, "", "#main");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe(`#${TOKEN}`);
    expect(card()).toHaveAttribute("data-state", "open");
    expect(asked()).toHaveLength(1);
  });

  it("the page in another language, without the token in its address, still knows it", async () => {
    answer("open");
    await opened("open");
    cleanup();
    window.history.replaceState(null, "", "/de/gift");
    answer("open");
    await opened("open");
    expect(asked().at(-1)).toEqual({ do: "gift_state", token: TOKEN });
  });

  it("a link that was cut, in a fresh tab: unknown, and nothing is asked", async () => {
    vi.resetModules();
    const fresh = await import("./GiftView");
    window.location.hash = `#${TOKEN.slice(1)}`;
    render(<fresh.GiftView strings={strings} playUrl={PLAY} />);
    await waitFor(() => expect(card()).toHaveAttribute("data-state", "unknown"));
    expect(seen()).toEqual(ROWS.unknown);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
