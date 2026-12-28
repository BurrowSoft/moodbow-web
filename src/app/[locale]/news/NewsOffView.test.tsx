import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewsOffView } from "./NewsOffView";

// The page behind "Unsubscribe": opening it asks nothing; one button does it.
const strings = { heading: "HEADING", note: "NOTE", button: "BUTTON", done: "DONE", error: "ERROR" };
const TOKEN = "C".repeat(43);
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example");
  window.location.hash = `#${TOKEN}`;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const answer = (state: string) => fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ state }) });
const card = () => screen.getByTestId("news-card");
const tap = () => fireEvent.click(screen.getByTestId("news-off"));

describe("the way out of the news", () => {
  it("opening it changes nothing and asks nothing", () => {
    render(<NewsOffView strings={strings} />);
    expect(card()).toHaveAttribute("data-state", "ask");
    expect(card()).toHaveTextContent("HEADINGNOTEBUTTON");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the button: off, once for two quick taps, and it says so", async () => {
    answer("off");
    render(<NewsOffView strings={strings} />);
    tap();
    tap();
    await waitFor(() => expect(card()).toHaveAttribute("data-state", "done"));
    expect(card()).toHaveTextContent("HEADINGDONENOTE");
    expect(screen.queryByTestId("news-off")).toBeNull();
    expect(screen.getByTestId("news-heading")).toHaveFocus();
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([{ do: "out", token: TOKEN }]);
  });

  it("never says it's done when it isn't: no answer, a link that isn't ours, still on", async () => {
    for (const reply of [() => fetchMock.mockRejectedValueOnce(new TypeError()), () => answer("unknown"), () => answer("on")]) {
      reply();
      render(<NewsOffView strings={strings} />);
      tap();
      expect(await screen.findByTestId("news-error")).toHaveTextContent("ERROR");
      expect(card()).toHaveAttribute("data-state", "ask");
      expect(screen.getByTestId("news-off")).toHaveAttribute("aria-disabled", "false");
      cleanup();
    }
  });

  it("the page in another language, without the token in its address, still knows it", async () => {
    render(<NewsOffView strings={strings} />);
    cleanup();
    window.history.replaceState(null, "", "/de/news");
    answer("off");
    render(<NewsOffView strings={strings} />);
    tap();
    await waitFor(() => expect(card()).toHaveAttribute("data-state", "done"));
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([{ do: "out", token: TOKEN }]);
  });

  it("Skip to content: the token goes back into the address, and the button still works", async () => {
    render(<NewsOffView strings={strings} />);
    act(() => {
      window.history.replaceState(null, "", "#main");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe(`#${TOKEN}`);
    answer("off");
    tap();
    await waitFor(() => expect(card()).toHaveAttribute("data-state", "done"));
  });

  it("a late answer for the link before never counts for the next one", async () => {
    let finish = (_: unknown) => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => (finish = r)));
    render(<NewsOffView strings={strings} />);
    tap();
    act(() => {
      window.location.hash = `#${"E".repeat(43)}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await act(async () => finish({ ok: true, json: async () => ({ state: "off" }) }));
    expect(card()).toHaveAttribute("data-state", "ask");
    expect(screen.getByTestId("news-off")).toHaveAttribute("aria-disabled", "false");
  });

  it("another link in the same tab hasn't been answered yet", async () => {
    answer("off");
    render(<NewsOffView strings={strings} />);
    tap();
    await waitFor(() => expect(card()).toHaveAttribute("data-state", "done"));
    act(() => {
      window.location.hash = `#${"D".repeat(43)}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(card()).toHaveAttribute("data-state", "ask");
  });
});
