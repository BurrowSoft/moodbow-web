import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localKey } from "@/lib/localData";
import { helpCardOpened, takeHelpCardMark } from "@/lib/safety/helpCardShown";
import messages from "@/messages/en.json";

const open = vi.fn();
const notNow = vi.fn();
vi.mock("./me/letters/actions", () => ({ openLetter: (...a: unknown[]) => open(...a), letterNotNow: (...a: unknown[]) => notNow(...a) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
const { LetterCard } = await import("./LetterCard");

const m = messages.letters;
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});
const TODAY = "2026-11-12";
const card = (today = TODAY, due = true) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LetterCard letter={due ? { id: "a", writtenLabel: "Friday, 9 October 2026" } : null} uid="u1" today={today} />
    </NextIntlClientProvider>,
  );

describe("LetterCard", () => {
  it("on its day: when it was written, Open and Not now, and no text in the page before Open", () => {
    card();
    expect(screen.getByTestId("letter-card")).toHaveTextContent(m.cardLine.replace("{date}", "Friday, 9 October 2026"));
    expect(screen.queryByTestId("letter-card-body")).toBeNull();
    expect(document.body.textContent).not.toContain("Dear me");
  });

  it("Open fetches its text then, and shows it", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me,\nYou did it." }));
    card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-open")));
    expect(open).toHaveBeenCalledWith("a");
    expect(screen.getByTestId("letter-card-body")).toHaveTextContent("You did it.");
  });

  it("Open stores nothing: the next load is as the server says", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me," }));
    card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-open")));
    expect(window.localStorage.getItem(localKey("letter-card-hidden", "u1", TODAY))).toBeNull();
    cleanup();
    card(TODAY, false);
    expect(document.body.textContent).toBe("");
  });

  it("the page read again while an opened letter is on screen: they go on reading it, with none due any more or the next one", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me,\nYou did it." }));
    const view = card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-open")));
    for (const letter of [null, { id: "b", writtenLabel: "Monday, 12 October 2026" }]) {
      view.rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <LetterCard letter={letter} uid="u1" today={TODAY} />
        </NextIntlClientProvider>,
      );
      expect(screen.getByTestId("letter-card")).toHaveTextContent(m.cardLine.replace("{date}", "Friday, 9 October 2026"));
      expect(screen.getByTestId("letter-card-body")).toHaveTextContent("You did it.");
    }
  });

  it("a failed Open stores nothing", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "error" }));
    card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-open")));
    expect(window.localStorage.getItem(localKey("letter-card-hidden", "u1", TODAY))).toBeNull();
  });

  it.each([
    ["Open", "letter-card-open", open],
    ["Not now", "letter-card-not-now", notNow],
  ])("%s, and the session has ended, under an open help card: the card goes on at sign-in (UX, 25 Dec)", async (_, button, action) => {
    action.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" }));
    card();
    const close = helpCardOpened();
    await act(async () => fireEvent.click(screen.getByTestId(button)));
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe("1");
    expect(screen.getByTestId("letter-card-failed")).toBeInTheDocument();
    close();
    takeHelpCardMark();
  });

  it("Not now: a week on, and the card goes, with focus to Today's heading", async () => {
    notNow.mockReturnValueOnce(Promise.resolve({ status: "ok" }));
    const heading = document.createElement("h1");
    heading.id = "today-title";
    heading.tabIndex = -1;
    document.body.append(heading);
    card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-not-now")));
    expect(notNow).toHaveBeenCalledWith("a");
    expect(screen.queryByTestId("letter-card")).toBeNull();
    expect(heading).toHaveFocus();
    heading.remove();
  });

  // UX 12 Nov (as the app): Not now means no letter card again today on this device, even after a
  // reload, so letters don't come one after another; tomorrow, or for someone else, it's back.
  it("after Not now, no letter card for the rest of today here, reload or not; tomorrow it's back", async () => {
    notNow.mockReturnValueOnce(Promise.resolve({ status: "ok" }));
    card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-not-now")));
    expect(window.localStorage.getItem(localKey("letter-card-hidden", "u1", TODAY))).toBe("1");
    cleanup();
    card();
    expect(screen.queryByTestId("letter-card")).toBeNull();
    cleanup();
    card("2026-11-13");
    expect(screen.getByTestId("letter-card")).toBeInTheDocument();
  });

  it.each(["1", "help"])("hidden for today (%s, the second from an older version of the page): nothing at all, letter or none", (kept) => {
    window.localStorage.setItem(localKey("letter-card-hidden", "u1", TODAY), kept);
    card();
    expect(screen.queryByTestId("letter-card")).toBeNull();
    cleanup();
    card(TODAY, false);
    expect(document.body.textContent).toBe("");
  });

  it("no letter due and nothing hidden: nothing", () => {
    card(TODAY, false);
    expect(document.body.textContent).toBe("");
  });

  it("a failed Not now hides nothing and stores nothing", async () => {
    notNow.mockReturnValueOnce(Promise.resolve({ status: "error" }));
    card();
    await act(async () => fireEvent.click(screen.getByTestId("letter-card-not-now")));
    expect(screen.getByTestId("letter-card")).toBeInTheDocument();
    expect(window.localStorage.getItem(localKey("letter-card-hidden", "u1", TODAY))).toBeNull();
  });

});
