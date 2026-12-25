import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { PROMPTS } from "@/lib/journal/prompts";
import { LIBRARY } from "@/lib/journal/promptLibrary";
import type { Entry } from "@/lib/journal/entry";
import { takeHelpCardMark } from "@/lib/safety/helpCardShown";

// The entry editor against mocked actions (CI has no Supabase to sign in to).
const saveEntry = vi.fn();
const deleteEntry = vi.fn();
const getEntry = vi.fn();
const push = vi.fn();
vi.mock("./actions", () => ({
  saveEntry: (...args: unknown[]) => saveEntry(...args),
  deleteEntry: (...args: unknown[]) => deleteEntry(...args),
  getEntry: (...args: unknown[]) => getEntry(...args),
}));
// Link: the help card's own links (the lifebuoy beside Back, audit batch H).
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The crisis list: none by default (as until the contract is synced).
let keywords: { version: number; languages: Record<string, { match: "word" | "substring"; phrases: string[] }> } | null = null;
vi.mock("@/lib/safety/keywords", () => ({
  get CRISIS_KEYWORDS() {
    return keywords;
  },
}));
// The save's wait, shortened (30 s in the app; withTimeout.test pins it).
// held: the action's own wait never settles either, as when Next holds the
// action's result behind its open router transition (Web Tester, #122 T2b).
let held = false;
vi.mock("@/lib/ui/withTimeout", async (orig) => {
  const real = await orig<typeof import("@/lib/ui/withTimeout")>();
  return { ...real, SAVE_WAIT_MS: 300, withTimeout: <T,>(call: Promise<T>, ms: number) => (held ? call : real.withTimeout(call, ms)) };
});
const { EntryEditor } = await import("./EntryEditor");
const { AnnounceContext, FocusTitleContext } = await import("../Announcer");

const NEW_ID = "11111111-1111-4111-8111-111111111111";
const DRAFT_ID = "22222222-2222-4222-8222-222222222222";
const ENTRY: Entry = { id: "33333333-3333-4333-8333-333333333333", entry_date: "2026-10-01", body: "Yesterday was calm.", is_moment: false, updated_at: "2026-10-01T20:00:00Z" };
const NEW_KEY = "mb:draft-entry:u1:new";
const EDIT_KEY = `mb:draft-entry:u1:${ENTRY.id}`;
const m = messages.entry;

const renderEditor = (initial: Entry | null = null) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <EntryEditor initial={initial} newId={initial?.id ?? NEW_ID} uid="u1" today="2026-10-02" />
    </NextIntlClientProvider>,
  );
const sent = (call = 0) => Object.fromEntries((saveEntry.mock.calls[call][1] as FormData).entries());
const type = (text: string) => fireEvent.change(screen.getByTestId("entry-text"), { target: { value: text } });
const stored = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? "null");
// The save's answer is in: Save takes presses again.
const answered = () => waitFor(() => expect(screen.getByTestId("entry-save")).not.toHaveAttribute("aria-disabled"));

beforeEach(() => {
  saveEntry.mockReset();
  deleteEntry.mockReset();
  getEntry.mockReset();
  getEntry.mockResolvedValue({ status: "ok", entry: null });
  push.mockReset();
  keywords = null;
  window.localStorage.clear();
});
afterEach(cleanup);

// Help everywhere (audit batch H): one lifebuoy beside Back, and it opens the help card.
describe("EntryEditor: help", () => {
  it("exactly one help control, named as everywhere, opening the help card", () => {
    renderEditor();
    const help = screen.getAllByRole("link", { name: messages.me.meGetHelpNow });
    expect(help).toHaveLength(1);
    expect(screen.getByTestId("entry-top-row")).toContainElement(help[0]);
    fireEvent.click(help[0]);
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  });

  it("with unsaved text too: the card at once, never the leave question; the text stays, and leaving still asks", () => {
    renderEditor();
    type("Half a thought");
    fireEvent.click(screen.getByTestId("editor-help"));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(screen.getByTestId("entry-text")).toHaveValue("Half a thought");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.getByTestId("entry-leave-dialog")).toBeInTheDocument();
  });
});

describe("EntryEditor: a new entry", () => {
  it("Save waits for text; a save sends the draft's id and today, then goes back to Today", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "Hello" } });
    renderEditor();
    expect(screen.getByTestId("entry-save")).toBeDisabled();
    expect(screen.getByLabelText(m.entryTextLabel)).toHaveAttribute("placeholder", m.entryPlaceholder);
    type("   ");
    expect(screen.getByTestId("entry-save")).toBeDisabled();
    type("Hello");
    fireEvent.click(screen.getByTestId("entry-moment"));
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(sent()).toEqual({ id: NEW_ID, entry_date: "2026-10-02", body: "Hello", is_moment: "true", expected_updated_at: "" });
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
  });

  it("autosaves a draft a moment after typing", async () => {
    renderEditor();
    type("Draft text");
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    await waitFor(() => expect(stored(NEW_KEY)).toMatchObject({ id: NEW_ID, body: "Draft text", date: "2026-10-02", isMoment: false, base: null }), { timeout: 3500 });
  });

  it("an unsaved draft from an earlier visit comes back, with its own id", async () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ id: DRAFT_ID, body: "Kept from before", date: "2026-10-01", isMoment: true, base: null }));
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: DRAFT_ID } });
    renderEditor();
    expect(screen.getByTestId("entry-text")).toHaveValue("Kept from before");
    expect(screen.getByTestId("entry-date")).toHaveValue("2026-10-01");
    expect(screen.getByTestId("entry-moment")).toBeChecked();
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalled());
    expect(sent()).toMatchObject({ id: DRAFT_ID, entry_date: "2026-10-01" });
  });

  it("a corrupt draft is ignored", () => {
    window.localStorage.setItem(NEW_KEY, "{oops");
    renderEditor();
    expect(screen.getByTestId("entry-text")).toHaveValue("");
  });

  it("over 20,000 characters, or a future date: the message shows and Save is off", () => {
    renderEditor();
    type("x".repeat(20001));
    expect(screen.getByTestId("entry-error")).toHaveTextContent(m.entryTooLong);
    expect(screen.getByTestId("entry-save")).toBeDisabled();
    type("ok");
    expect(screen.getByTestId("entry-date")).toHaveAttribute("max", "2026-10-02");
    fireEvent.change(screen.getByTestId("entry-date"), { target: { value: "2026-10-03" } });
    expect(screen.getByTestId("entry-error")).toHaveTextContent(messages.today.errDateInFuture);
    expect(screen.getByTestId("entry-save")).toBeDisabled();
  });

  it("a save that never answers: after the wait, the generic error, the text and its draft kept (the timeout audit)", async () => {
    saveEntry.mockReturnValue(new Promise(() => {}));
    renderEditor();
    type("Still here");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toHaveTextContent(messages.today.errGeneric);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-text")).toHaveValue("Still here");
    expect(stored(NEW_KEY)).toMatchObject({ body: "Still here" });
    expect(screen.getByTestId("entry-save")).toBeEnabled();
  });

  it("…even when the action itself can't settle: the editor's own wait shows the error and Save works again (#122 T2b)", async () => {
    // Answered at the end: an action left open keeps every later transition
    // in this file from committing (React entangles them with it).
    let answer: (state: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    held = true;
    try {
      renderEditor();
      type("Held");
      fireEvent.click(screen.getByTestId("entry-save"));
      expect(screen.getByTestId("entry-save")).toHaveAttribute("aria-disabled", "true");
      expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toHaveTextContent(messages.today.errGeneric);
      expect(screen.getByTestId("entry-save")).not.toHaveAttribute("aria-disabled");
      expect(screen.getByTestId("entry-text")).toHaveValue("Held");
      expect(stored(NEW_KEY)).toMatchObject({ body: "Held" });
      expect(push).not.toHaveBeenCalled();
    } finally {
      held = false;
      await act(async () => answer({ status: "error", error: "generic" }));
    }
  });

  describe("a save that lands after the wait (#190 R6)", () => {
    const late = (body: string) => ({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body, updated_at: "2026-10-02T11:00:00Z" } });
    const waitOut = async (text: string) => {
      let answer: (state: unknown) => void = () => {};
      let fail: (reason: unknown) => void = () => {};
      saveEntry.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          answer = resolve;
          fail = reject;
        }),
      );
      type(text);
      fireEvent.click(screen.getByTestId("entry-save"));
      expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toHaveTextContent(messages.today.errGeneric);
      await waitFor(() => expect(screen.getByTestId("entry-save")).not.toHaveAttribute("aria-disabled"));
      return { answer, fail };
    };

    it("the error goes and the draft with it; the editor stays, and the next Save updates that version", async () => {
      renderEditor();
      const { answer } = await waitOut("Slow");
      await act(async () => answer(late("Slow")));
      await waitFor(() => expect(screen.queryByTestId("entry-error")).toBeNull());
      expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByTestId("entry-text")).toHaveValue("Slow");
      saveEntry.mockResolvedValueOnce(late("Slow, and more"));
      type("Slow, and more");
      fireEvent.click(screen.getByTestId("entry-save"));
      await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(2));
      expect(sent(1)).toMatchObject({ body: "Slow, and more", expected_updated_at: "2026-10-02T11:00:00Z" });
    });

    it("screen readers hear Saved, once", async () => {
      const announce = vi.fn();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AnnounceContext.Provider value={announce}>
            <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-02" />
          </AnnounceContext.Provider>
        </NextIntlClientProvider>,
      );
      const { answer } = await waitOut("Slow");
      expect(announce).not.toHaveBeenCalled();
      await act(async () => answer(late("Slow")));
      await waitFor(() => expect(announce).toHaveBeenCalledWith(messages.today.checkinSaved));
      expect(announce).toHaveBeenCalledTimes(1);
    });

    it("typed since: the newer text stays as a draft on top of that version", async () => {
      renderEditor();
      const { answer } = await waitOut("Slow");
      type("Slow, typed on");
      await act(async () => answer(late("Slow")));
      await waitFor(() => expect(screen.queryByTestId("entry-error")).toBeNull());
      expect(screen.getByTestId("entry-text")).toHaveValue("Slow, typed on");
      expect(stored(NEW_KEY)).toMatchObject({ body: "Slow, typed on", base: "2026-10-02T11:00:00Z" });
    });

    it("it fails after all, or answers an error: the error stays, and so does the draft", async () => {
      renderEditor();
      const { fail } = await waitOut("Slow");
      await act(async () => fail(new TypeError("Failed to fetch")));
      expect(screen.getByTestId("entry-error")).toHaveTextContent(messages.today.errGeneric);
      expect(stored(NEW_KEY)).toMatchObject({ body: "Slow" });
    });

    it("a newer press is under way: the old answer leaves its error and its base alone", async () => {
      renderEditor();
      const { answer } = await waitOut("Slow");
      saveEntry.mockReturnValueOnce(new Promise(() => {}));
      type("Newer");
      fireEvent.click(screen.getByTestId("entry-save"));
      await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(2));
      await act(async () => answer(late("Slow")));
      expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toBeInTheDocument();
      expect(screen.getByTestId("entry-text")).toHaveValue("Newer");
    });
  });

  it("while a save is out: Save says so (aria-disabled) but isn't disabled, so focus stays on it; a second press sends nothing", async () => {
    let answer: (state: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderEditor();
    type("Once");
    const save = screen.getByTestId("entry-save");
    save.focus();
    fireEvent.click(save);
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).not.toBeDisabled();
    expect(screen.getByTestId("entry-save-top")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(save);
    expect(saveEntry).toHaveBeenCalledTimes(1);
    await act(async () => answer({ status: "error", error: "generic" }));
    expect(await screen.findByTestId("entry-error")).toHaveTextContent(messages.today.errGeneric);
    expect(save).toHaveFocus();
    expect(save).not.toHaveAttribute("aria-disabled");
  });

  it("a failed request (offline): the generic error, and the draft stays", async () => {
    saveEntry.mockRejectedValue(new TypeError("Failed to fetch"));
    renderEditor();
    type("Not lost");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("entry-error")).toHaveTextContent(messages.today.errGeneric);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-text")).toHaveValue("Not lost");
  });
});

describe("EntryEditor: the top row (Save in reach with the keyboard up; the app)", () => {
  it("holds the screen's Back and a Save that saves; the error comes right under it", async () => {
    saveEntry.mockRejectedValue(new TypeError("Failed to fetch"));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-02" back={<button type="button" data-testid="nav-back" />} />
      </NextIntlClientProvider>,
    );
    const row = screen.getByTestId("entry-top-row");
    expect(row).toContainElement(screen.getByTestId("nav-back"));
    const top = screen.getByTestId("entry-save-top");
    expect(row).toContainElement(top);
    expect(top).toHaveTextContent(m.entrySave);
    expect(top).toBeDisabled();
    type("From the top");
    expect(top).toBeEnabled();
    fireEvent.click(top);
    await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ body: "From the top" });
    const error = await screen.findByTestId("entry-error");
    expect(row.nextElementSibling).toBe(error);
    // Pinned with the row on a narrow screen, so scrolled text can't hide it (#123 N2).
    expect(row.parentElement).toHaveClass("sticky");
    expect(row.parentElement).toContainElement(error);
  });
});

describe("EntryEditor: leaving", () => {
  it("unchanged: Cancel just goes back", () => {
    renderEditor(ENTRY);
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(push).toHaveBeenCalledWith("/app");
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
  });

  it("changed: asks; Keep draft saves it locally and leaves", () => {
    renderEditor();
    type("Half a thought");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.getByRole("dialog", { name: m.entryLeaveTitle })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entry-keep-draft"));
    expect(stored(NEW_KEY)).toMatchObject({ body: "Half a thought" });
    expect(push).toHaveBeenCalledWith("/app");
  });

  it("changed: Discard drops the draft and leaves", () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ id: DRAFT_ID, body: "Old draft", date: "2026-10-02", isMoment: false, base: null }));
    renderEditor();
    fireEvent.click(screen.getByTestId("entry-cancel"));
    fireEvent.click(screen.getByTestId("entry-discard"));
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    expect(push).toHaveBeenCalledWith("/app");
  });

  it("closing the tab with changes: the browser's own prompt, and the draft is written first", () => {
    renderEditor();
    type("Before closing");
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(stored(NEW_KEY)).toMatchObject({ body: "Before closing" });
  });

  it("with the help card open: no browser prompt (Chrome takes a tap on its numbers for leaving), and the draft is written all the same", () => {
    renderEditor();
    type("Before calling");
    fireEvent.click(screen.getByTestId("editor-help"));
    const call = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(call);
    expect(call.defaultPrevented).toBe(false);
    expect(stored(NEW_KEY)).toMatchObject({ body: "Before calling" });
    fireEvent.click(screen.getByTestId("safety-close"));
    const close = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(close);
    expect(close.defaultPrevented).toBe(true);
  });

  it("a phone sending the tab to the background: the text not yet autosaved is written then (the app's #101)", () => {
    const setVisibility = (state: DocumentVisibilityState) => Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
    try {
      renderEditor();
      type("Typed just now");
      // Within the 2 s autosave: nothing written yet.
      expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
      setVisibility("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      expect(stored(NEW_KEY)).toMatchObject({ body: "Typed just now" });
      setVisibility("visible");
      type("Typed just now, and more");
      window.dispatchEvent(new Event("pagehide"));
      expect(stored(NEW_KEY)).toMatchObject({ body: "Typed just now, and more" });
    } finally {
      setVisibility("visible");
    }
  });

  it("hidden with nothing to keep, or after Discard: nothing is written", () => {
    renderEditor();
    window.dispatchEvent(new Event("pagehide"));
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    type("Not wanted");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    fireEvent.click(screen.getByTestId("entry-discard"));
    window.dispatchEvent(new Event("pagehide"));
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
  });

  it("Escape closes a dialog", () => {
    renderEditor();
    type("x");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
  });
});

describe("EntryEditor: editing", () => {
  it("starts from the entry, sends its updated_at as the lock", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, body: "Edited" } });
    renderEditor(ENTRY);
    expect(screen.getByTestId("entry-text")).toHaveValue(ENTRY.body);
    type("Edited");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(sent()).toMatchObject({ id: ENTRY.id, entry_date: ENTRY.entry_date, body: "Edited", expected_updated_at: ENTRY.updated_at });
  });

  it("a draft of this entry comes back with the version it started from; another entry's doesn't", () => {
    window.localStorage.setItem(EDIT_KEY, JSON.stringify({ id: ENTRY.id, body: "Unsaved edit", date: ENTRY.entry_date, isMoment: false, base: "2026-10-01T19:00:00Z" }));
    renderEditor(ENTRY);
    expect(screen.getByTestId("entry-text")).toHaveValue("Unsaved edit");
    cleanup();
    window.localStorage.setItem(EDIT_KEY, JSON.stringify({ id: DRAFT_ID, body: "Wrong entry", date: ENTRY.entry_date, isMoment: false, base: null }));
    renderEditor(ENTRY);
    expect(screen.getByTestId("entry-text")).toHaveValue(ENTRY.body);
  });

  it("delete asks first, then deletes this entry and drops its draft", async () => {
    deleteEntry.mockResolvedValue({ status: "idle" });
    renderEditor(ENTRY);
    type("changed");
    fireEvent.click(screen.getByTestId("entry-delete"));
    const dialog = screen.getByRole("dialog", { name: m.entryDeleteTitle });
    expect(dialog).toHaveAccessibleDescription(m.entryDeleteBody);
    fireEvent.click(screen.getByTestId("entry-delete-confirm"));
    await waitFor(() => expect(deleteEntry).toHaveBeenCalled());
    expect(Object.fromEntries((deleteEntry.mock.calls[0][1] as FormData).entries())).toEqual({ id: ENTRY.id, from: "/app" });
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("deleted: 'Entry deleted' is said from above the routes (the redirect replaces the page; parity with the app); not when the session ended", async () => {
    const onError = vi.spyOn(console, "error").mockImplementation(() => {});
    const swallow = (e: Event) => e.preventDefault();
    window.addEventListener("error", swallow);
    try {
      for (const [url, said] of [
        ["/app/timeline", true],
        ["/th/app", true],
        ["/sign-in?signed_out=session", false],
      ] as const) {
        const announce = vi.fn();
        const focusTitle = vi.fn();
        deleteEntry.mockReset();
        deleteEntry.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};303;` }));
        const view = render(
          <AnnounceContext.Provider value={announce}>
            <FocusTitleContext.Provider value={focusTitle}>
              <NextIntlClientProvider locale="en" messages={messages}>
                <EntryEditor initial={ENTRY} newId={ENTRY.id} uid="u1" today="2026-10-02" />
              </NextIntlClientProvider>
            </FocusTitleContext.Provider>
          </AnnounceContext.Provider>,
        );
        fireEvent.click(screen.getByTestId("entry-delete"));
        fireEvent.click(screen.getByTestId("entry-delete-confirm"));
        await waitFor(() => expect(deleteEntry).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 20));
        if (said) expect(announce, url).toHaveBeenCalledWith(m.entryDeletedAnnounce);
        else expect(announce, url).not.toHaveBeenCalled();
        // App #104: focus goes to the destination's title once it's there.
        expect(focusTitle, url).toHaveBeenCalledTimes(said ? 1 : 0);
        view.unmount();
      }
    } finally {
      window.removeEventListener("error", swallow);
      onError.mockRestore();
    }
  });

  it("a new entry has no Delete", () => {
    renderEditor();
    expect(screen.queryByTestId("entry-delete")).toBeNull();
  });
});

describe("EntryEditor: every way out asks (decision 206)", () => {
  // A link elsewhere in the page (the tab bar, the Back chevron). Its own
  // listener stands in for the router: it sees the click only when let through.
  const renderWithLink = (initial: Entry | null = null, href = "/app/timeline") => {
    const view = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <a href={href} data-testid="nav-link">
          {messages.app.tabTimeline}
        </a>
        <EntryEditor initial={initial} newId={initial?.id ?? NEW_ID} uid="u1" today="2026-10-02" />
      </NextIntlClientProvider>,
    );
    const reached = vi.fn((e: Event) => e.preventDefault());
    screen.getByTestId("nav-link").addEventListener("click", reached);
    return { ...view, reached };
  };

  it("a link with unsaved text is held and asks; Keep editing stays, the link never sees the click", () => {
    const { reached } = renderWithLink();
    type("Half a thought");
    fireEvent.click(screen.getByTestId("nav-link"));
    expect(screen.getByRole("dialog", { name: m.entryLeaveTitle })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entry-keep-editing"));
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    expect(reached).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("Keep draft keeps it and goes on through the same link (once), not to Today", async () => {
    const { reached } = renderWithLink();
    type("Half a thought");
    fireEvent.click(screen.getByTestId("nav-link"));
    fireEvent.click(screen.getByTestId("entry-keep-draft"));
    expect(stored(NEW_KEY)).toMatchObject({ body: "Half a thought" });
    await waitFor(() => expect(reached).toHaveBeenCalledTimes(1));
    expect(push).not.toHaveBeenCalled();
  });

  it("Discard drops it and goes on through the link", async () => {
    const { reached } = renderWithLink(ENTRY);
    type("changed");
    fireEvent.click(screen.getByTestId("nav-link"));
    fireEvent.click(screen.getByTestId("entry-discard"));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    await waitFor(() => expect(reached).toHaveBeenCalledTimes(1));
  });

  it("nothing to keep, a new tab (Ctrl/⌘), or another site: the link just works", () => {
    const { reached, unmount } = renderWithLink();
    fireEvent.click(screen.getByTestId("nav-link"));
    expect(reached).toHaveBeenCalledTimes(1);
    type("Some text");
    fireEvent.click(screen.getByTestId("nav-link"), { ctrlKey: true });
    fireEvent.click(screen.getByTestId("nav-link"), { metaKey: true });
    expect(reached).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    unmount();
    const other = renderWithLink(null, "https://example.org/");
    type("Some text");
    fireEvent.click(screen.getByTestId("nav-link"));
    expect(other.reached).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
  });

  it("a new entry with only the date or moment changed has nothing to keep: no dialog, no browser prompt", () => {
    renderEditor();
    fireEvent.change(screen.getByTestId("entry-date"), { target: { value: "2026-09-20" } });
    fireEvent.click(screen.getByTestId("entry-moment"));
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    expect(push).toHaveBeenCalledWith("/app");
  });

  it("an existing entry with only the moment changed asks", () => {
    renderEditor(ENTRY);
    fireEvent.click(screen.getByTestId("entry-moment"));
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.getByTestId("entry-leave-dialog")).toBeInTheDocument();
  });

  it("Keep editing is the filled default; Discard and Keep draft are outlined", () => {
    renderEditor();
    type("x");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.getByTestId("entry-keep-editing")).toHaveClass("bg-accent");
    expect(screen.getByTestId("entry-keep-draft")).not.toHaveClass("bg-accent");
    expect(screen.getByTestId("entry-discard")).not.toHaveClass("bg-accent");
  });
});

describe("EntryEditor: ways out that aren't links ask too (the keyboard shortcuts; reviewer M1)", () => {
  it("with unsaved text, leaveThen opens the dialog; Keep editing stays, Keep draft then goes", async () => {
    const { leaveThen } = await import("@/lib/ui/leaveGuard");
    renderEditor();
    type("Half a thought");
    const go = vi.fn();
    act(() => leaveThen(go));
    expect(screen.getByRole("dialog", { name: m.entryLeaveTitle })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entry-keep-editing"));
    expect(go).not.toHaveBeenCalled();
    act(() => leaveThen(go));
    fireEvent.click(screen.getByTestId("entry-keep-draft"));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(stored(NEW_KEY)).toMatchObject({ body: "Half a thought" });
    expect(push).not.toHaveBeenCalled();
  });

  it("the way out runs only once the dialog has closed: nothing inert, its focus restored, so the way out's own focus sticks (#110 P8: c + Discard)", async () => {
    const { leaveThen } = await import("@/lib/ui/leaveGuard");
    renderEditor();
    type("Half a thought");
    // The page the shortcut lands on, and what "c" focuses there.
    const target = document.createElement("button");
    document.body.appendChild(target);
    const seen: { inert: number; dialog: boolean }[] = [];
    const go = vi.fn(() => {
      seen.push({ inert: document.querySelectorAll("[inert]").length, dialog: !!screen.queryByTestId("entry-leave-dialog") });
      target.focus();
    });
    screen.getByTestId("entry-save").focus();
    act(() => leaveThen(go));
    fireEvent.click(screen.getByTestId("entry-discard"));
    // Not inside the click: the dialog is still closing then.
    expect(go).not.toHaveBeenCalled();
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(seen).toEqual([{ inert: 0, dialog: false }]);
    expect(target).toHaveFocus();
    target.remove();
  });

  it("nothing to keep: it goes at once; with the editor gone, there's no guard left", async () => {
    const { leaveThen } = await import("@/lib/ui/leaveGuard");
    const { unmount } = renderEditor();
    const go = vi.fn();
    leaveThen(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    type("Typed");
    unmount();
    leaveThen(go);
    expect(go).toHaveBeenCalledTimes(2);
  });
});

describe("EntryEditor: Mark as a moment is a switch (decision 206)", () => {
  it("named by its label, described by its hint, and its state is exposed", () => {
    renderEditor();
    const sw = screen.getByRole("switch", { name: m.entryMoment });
    expect(sw).toHaveAccessibleDescription(m.entryMomentHint);
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    expect(sw).toHaveAttribute("aria-checked", "true");
  });
});

describe("EntryEditor: changed on another device (decision 87)", () => {
  const OTHER = { ...ENTRY, body: "Their version", updated_at: "2026-10-02T08:00:00Z" };

  it("stale, but the server's version is exactly this text, date and moment (our own late save): saved and back, no dialog (after the timeout audit)", async () => {
    const mine = { ...ENTRY, body: "My version", updated_at: "2026-10-02T08:00:00Z" };
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: mine });
    renderEditor(ENTRY);
    type("My version");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(screen.queryByTestId("entry-conflict-dialog")).toBeNull();
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("stale with a different version (only the moment differs): the dialog as before", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: { ...ENTRY, body: "My version", is_moment: true, updated_at: "2026-10-02T08:00:00Z" } });
    renderEditor(ENTRY);
    type("My version");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByRole("dialog", { name: m.entryConflictTitle })).toBeInTheDocument();
  });

  it("Keep mine: saves mine again, locked to the version just seen", async () => {
    saveEntry.mockResolvedValueOnce({ status: "error", error: "stale", latest: OTHER });
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...OTHER, body: "My version", updated_at: "2026-10-02T09:00:00Z" } });
    renderEditor(ENTRY);
    type("My version");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByRole("dialog", { name: m.entryConflictTitle })).toHaveAccessibleDescription(m.entryConflictBody);
    fireEvent.click(screen.getByTestId("entry-conflict-keep-mine"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(2));
    expect(sent(1)).toMatchObject({ body: "My version", expected_updated_at: OTHER.updated_at });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
  });

  it("Use the other one: loads it and drops my draft", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: OTHER });
    renderEditor(ENTRY);
    type("My version");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("entry-conflict-use-other"));
    expect(screen.getByTestId("entry-text")).toHaveValue("Their version");
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    // Now unchanged: Cancel leaves without asking.
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(push).toHaveBeenCalledWith("/app");
  });

  it("Cancel: back to my text, nothing sent", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: OTHER });
    renderEditor(ENTRY);
    type("My version");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("entry-conflict-cancel"));
    expect(screen.getByTestId("entry-text")).toHaveValue("My version");
    expect(saveEntry).toHaveBeenCalledTimes(1);
  });

  it("deleted there: its own dialog; Keep it re-creates it with the same id", async () => {
    saveEntry.mockResolvedValueOnce({ status: "error", error: "stale", latest: null });
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: ENTRY });
    renderEditor(ENTRY);
    type("Still mine");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByRole("dialog", { name: m.entryDeletedTitle })).toHaveAccessibleDescription(m.entryDeletedBody);
    expect(screen.queryByTestId("entry-conflict-cancel")).toBeNull();
    fireEvent.click(screen.getByTestId("entry-deleted-keep"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(2));
    expect(sent(1)).toMatchObject({ id: ENTRY.id, body: "Still mine", expected_updated_at: "" });
  });

  it("deleted there: Delete it drops the draft and goes back to Today", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: null });
    renderEditor(ENTRY);
    type("Still mine");
    await act(async () => {
      fireEvent.click(screen.getByTestId("entry-save"));
    });
    fireEvent.click(await screen.findByTestId("entry-deleted-discard"));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    expect(push).toHaveBeenCalledWith("/app");
  });
});

describe("EntryEditor: nothing typed is lost (reviewer #12)", () => {
  it("Save keeps the text as a draft before the request (a redirect unmounts the editor)", async () => {
    let answer: (value: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderEditor();
    type("Pasted and saved at once");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(stored(NEW_KEY)).toMatchObject({ id: NEW_ID, body: "Pasted and saved at once" });
    // Settle it: React entangles pending actions, and an open one would hold
    // back the next tests' transitions.
    await act(async () => answer({ status: "error", error: "generic" }));
  });

  it("leaving with unsaved text by any route (unmount) keeps the draft", () => {
    const { unmount } = renderEditor();
    type("Typed, then the tab bar");
    unmount();
    expect(stored(NEW_KEY)).toMatchObject({ body: "Typed, then the tab bar" });
  });

  it("a save answered after leaving and coming back: the newer draft stays, and nothing leaves (the app's #101, note 2)", async () => {
    let answer: (value: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const first = renderEditor();
    type("First");
    fireEvent.click(screen.getByTestId("entry-save"));
    first.unmount();
    // Back in the editor: the draft is restored, and more is typed.
    renderEditor();
    expect(screen.getByTestId("entry-text")).toHaveValue("First");
    type("First, and more");
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(stored(NEW_KEY)).toMatchObject({ id: NEW_ID, body: "First, and more" });
    await act(async () => answer({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "First" } }));
    expect(stored(NEW_KEY)).toMatchObject({ id: NEW_ID, body: "First, and more" });
    expect(screen.getByTestId("entry-text")).toHaveValue("First, and more");
    expect(push).not.toHaveBeenCalled();
  });

  it("typed while the save was out, still in the editor: it stays, with the newer text on top of the saved version (UX, #143 F1)", async () => {
    let answer: (value: unknown) => void = () => {};
    saveEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    renderEditor(ENTRY);
    type("Calm, then busy.");
    fireEvent.click(screen.getByTestId("entry-save"));
    type("Calm, then busy. Then calm again.");
    const SAVED = { ...ENTRY, body: "Calm, then busy.", updated_at: "2026-10-02T09:00:00Z" };
    await act(async () => answer({ status: "saved", entry: SAVED }));
    expect(screen.getByTestId("entry-text")).toHaveValue("Calm, then busy. Then calm again.");
    expect(push).not.toHaveBeenCalled();
    expect(stored(EDIT_KEY)).toMatchObject({ body: "Calm, then busy. Then calm again.", base: SAVED.updated_at });
    // The next Save is a plain update of the version just saved.
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...SAVED, body: "Calm, then busy. Then calm again.", updated_at: "2026-10-02T09:01:00Z" } });
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(2));
    expect(sent(1)).toMatchObject({ body: "Calm, then busy. Then calm again.", expected_updated_at: SAVED.updated_at });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("typed and autosaved during the save, then back to what was sent: saved, no draft left, and the editor leaves (Reviewer, #143)", async () => {
    let answer: (value: unknown) => void = () => {};
    saveEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    renderEditor(ENTRY);
    type("A");
    fireEvent.click(screen.getByTestId("entry-save"));
    type("AB");
    // The autosave of "AB" (as the 2 s timer would write it).
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(stored(EDIT_KEY)).toMatchObject({ body: "AB" });
    type("A");
    await act(async () => answer({ status: "saved", entry: { ...ENTRY, body: "A", updated_at: "2026-10-02T09:00:00Z" } }));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("nothing typed while the save was out: as before, the draft is cleared and the editor leaves", async () => {
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...ENTRY, body: "Just this.", updated_at: "2026-10-02T09:00:00Z" } });
    renderEditor(ENTRY);
    type("Just this.");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("a save answered after leaving, nothing newer typed: its own draft is cleared, and nothing leaves", async () => {
    let answer: (value: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const first = renderEditor();
    type("Only this");
    fireEvent.click(screen.getByTestId("entry-save"));
    first.unmount();
    expect(stored(NEW_KEY)).toMatchObject({ body: "Only this" });
    await act(async () => answer({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "Only this" } }));
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("after a save, Discard or Delete nothing is written back", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: NEW_ID, body: "Done" } });
    const first = renderEditor();
    type("Done");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    first.unmount();
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();

    const second = renderEditor();
    type("Throw away");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    fireEvent.click(screen.getByTestId("entry-discard"));
    second.unmount();
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
  });

  it("Delete fails offline: an error, not a crash, and the edit is kept again", async () => {
    deleteEntry.mockRejectedValue(new TypeError("Failed to fetch"));
    const { unmount } = renderEditor(ENTRY);
    type("changed");
    fireEvent.click(screen.getByTestId("entry-delete"));
    fireEvent.click(screen.getByTestId("entry-delete-confirm"));
    expect(await screen.findByTestId("entry-error")).toHaveTextContent(messages.today.errGeneric);
    unmount();
    expect(stored(EDIT_KEY)).toMatchObject({ body: "changed" });
  });
});

describe("EntryEditor: a restored new draft that was already saved (reviewer #12)", () => {
  const draft = { id: DRAFT_ID, body: "Saved before", date: "2026-10-02", isMoment: false, base: null };
  const row = { id: DRAFT_ID, entry_date: "2026-10-02", body: "Saved before", is_moment: false, updated_at: "2026-10-02T07:00:00Z" };

  it("not on the server: keeps writing it", async () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify(draft));
    renderEditor();
    await waitFor(() => expect(getEntry).toHaveBeenCalledWith(DRAFT_ID));
    expect(screen.getByTestId("entry-text")).toHaveValue("Saved before");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saved with the same text: the draft is dropped and Write starts a fresh entry", async () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify(draft));
    getEntry.mockResolvedValue({ status: "ok", entry: row });
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...row, id: NEW_ID, body: "Fresh" } });
    renderEditor();
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveValue(""));
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    type("Fresh");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalled());
    expect(sent()).toMatchObject({ id: NEW_ID, expected_updated_at: "" });
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("saved with the same flagged text: its card again, over the fresh entry", async () => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["want to die"] } } };
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ ...draft, body: "I want to die." }));
    getEntry.mockResolvedValue({ status: "ok", entry: { ...row, body: "I want to die." } });
    renderEditor();
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("entry-text")).toHaveValue("");
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    fireEvent.click(screen.getByTestId("safety-close"));
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveFocus());
  });

  it("saved and edited since: the decision 87 dialog, never a silent overwrite", async () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify(draft));
    getEntry.mockResolvedValue({ status: "ok", entry: { ...row, body: "Edited from Today" } });
    saveEntry.mockResolvedValue({ status: "saved", entry: row });
    renderEditor();
    expect(await screen.findByRole("dialog", { name: m.entryConflictTitle })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entry-conflict-keep-mine"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalled());
    expect(sent()).toMatchObject({ id: DRAFT_ID, body: "Saved before", expected_updated_at: row.updated_at });
  });
});

describe("Dialog focus", () => {
  it("the leave dialog starts on Keep editing (the safe choice, decision 143), and Tab stays inside", () => {
    renderEditor();
    type("x");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    const editing = screen.getByTestId("entry-keep-editing");
    const discard = screen.getByTestId("entry-discard");
    expect(editing).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(discard).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(editing).toHaveFocus();
  });

  it("Keep editing closes the dialog and stays on the text, nothing saved or discarded", () => {
    renderEditor();
    type("still writing");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    fireEvent.click(screen.getByTestId("entry-keep-editing"));
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-text")).toHaveValue("still writing");
  });

  it("the delete dialog starts on Cancel; focus goes back to Delete when it closes", () => {
    renderEditor(ENTRY);
    const opener = screen.getByTestId("entry-delete");
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByTestId("entry-delete-cancel")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(opener).toHaveFocus();
  });
});

describe("EntryEditor: a new entry for an earlier day (Timeline → Add an entry)", () => {
  it("starts on that day and saves for it", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: NEW_ID } });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-02" startDate="2026-09-28" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("entry-date")).toHaveValue("2026-09-28");
    type("Remembered later");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(saveEntry).toHaveBeenCalled());
    expect(sent()).toMatchObject({ entry_date: "2026-09-28" });
  });
});

describe("EntryEditor: the safety card after a flagged save (M8, decisions 124/125)", () => {
  it("a flagged save stays on the saved entry and opens the card; closing it puts focus back in the entry", async () => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["want to die"] } } };
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "Some days I want to die." } });
    renderEditor();
    type("Some days I want to die.");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(saveEntry).toHaveBeenCalledTimes(1);
    await answered();
    expect(push).not.toHaveBeenCalled();
    // Focus moves in the dialog's effect: wait for it (flaky under load).
    await waitFor(() => expect(screen.getByRole("heading", { name: messages.safety.safetyTitle })).toHaveFocus());
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveFocus());
  });

  it("after the card, saving again is an ordinary update of that version (no conflict), and a flagged text shows the card again (reviewer #35)", async () => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["want to die"] } } };
    const first = { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "I want to die.", updated_at: "2026-10-02T10:00:00Z" };
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: first });
    renderEditor();
    type("I want to die.");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("safety-close"));
    await answered();
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...first, body: "I want to die. Still.", updated_at: "2026-10-02T10:05:00Z" } });
    type("I want to die. Still.");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(sent(1)).toMatchObject({ id: NEW_ID, body: "I want to die. Still.", expected_updated_at: "2026-10-02T10:00:00Z" });
    await answered();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(screen.queryByTestId("entry-conflict-dialog")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("edits typed after the card are kept as a draft on leaving, based on the saved version", async () => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["want to die"] } } };
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "I want to die.", updated_at: "2026-10-02T10:00:00Z" } });
    const view = renderEditor();
    type("I want to die.");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("safety-close"));
    await answered();
    type("I want to die. And more.");
    view.unmount();
    expect(stored(NEW_KEY)).toMatchObject({ id: NEW_ID, body: "I want to die. And more.", base: "2026-10-02T10:00:00Z" });
  });

  it("an ordinary save, or no list yet: no card, back to Today as before", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "Some days I want to die." } });
    renderEditor();
    type("Some days I want to die.");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });
});

describe("EntryEditor: the safety card as Save is pressed, before the answer (UX & PM 2026-12-25)", () => {
  // A made-up list of one phrase: what's tested is when the card comes.
  const FLAGGED = "A flagged line.";
  let answer: (state: unknown) => void;
  beforeEach(() => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["flagged line"] } } };
    saveEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  });
  const landed = (over: object = {}) => ({ status: "saved", entry: { ...ENTRY, body: FLAGGED, updated_at: "2026-10-02T10:00:00Z", ...over } });

  it("the card is there while the save is out; leaving then loses nothing, and the late answer does no harm", async () => {
    const view = renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(saveEntry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("entry-save")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    view.unmount();
    await act(async () => answer(landed()));
    expect(push).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("closed before the answer: the save stays on the entry, and the card doesn't come back", async () => {
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveFocus());
    await act(async () => answer(landed()));
    await answered();
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-text")).toHaveValue(FLAGGED);
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("closed, and typed on before the answer: no second card, and the newer text is a draft on the saved version", async () => {
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    type("A calm day.");
    await act(async () => answer(landed()));
    await answered();
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(stored(EDIT_KEY)).toMatchObject({ body: "A calm day.", base: "2026-10-02T10:00:00Z" });
  });

  it.each([
    ["changed", "entry-conflict-dialog", { ...ENTRY, body: "Another version" }],
    ["deleted", "entry-deleted-dialog", null],
  ])("%s elsewhere: the card first; the question comes once it's closed, with the focus in it", async (_, question, latest) => {
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    await act(async () => answer({ status: "error", error: "stale", latest }));
    await answered();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(screen.queryByTestId(question)).toBeNull();
    // One Escape closes the card alone.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("safety-card")).toBeNull();
    const dialog = screen.getByTestId(question);
    // Past the card's own move back to the text (a 0 ms timer).
    await act(async () => {
      await new Promise((done) => setTimeout(done, 5));
    });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it("Keep mine is a press of its own: the card again at once, and not a third time at its answer", async () => {
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    await act(async () => answer({ status: "error", error: "stale", latest: { ...ENTRY, body: "Another version" } }));
    await answered();
    saveEntry.mockResolvedValueOnce(landed());
    fireEvent.click(screen.getByTestId("entry-conflict-keep-mine"));
    fireEvent.click(screen.getByTestId("safety-close"));
    await answered();
    expect(saveEntry).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("an ordinary text while its save is out: no card", async () => {
    renderEditor(ENTRY);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    await act(async () => answer(landed({ body: "A calm day." })));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("the help button's card while an ordinary save is out: a question waits for it too", async () => {
    renderEditor(ENTRY);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("editor-help"));
    await act(async () => answer({ status: "error", error: "stale", latest: { ...ENTRY, body: "Another version" } }));
    await answered();
    expect(screen.getByTestId("safety-card").closest("[inert]")).toBeNull();
    expect(screen.queryByTestId("entry-conflict-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(screen.getByTestId("entry-conflict-dialog").closest("[inert]")).toBeNull();
  });

  it("the help button's card while an ordinary save is out: the save landing doesn't take it away", async () => {
    renderEditor(ENTRY);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("editor-help"));
    await act(async () => answer(landed({ body: "A calm day." })));
    await answered();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("safety-close"));
    // It's saved: leaving asks nothing.
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    expect(push).toHaveBeenCalledWith("/app");
  });
});

describe("EntryEditor: the session ends while a help card is open (UX, 25 Dec)", () => {
  // The same made-up list. The redirect is the page's own way out: React reports it, as it does in the browser.
  const FLAGGED = "A flagged line.";
  const ended = () => Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" });
  const mark = () => window.sessionStorage.getItem("moodbow.help-open");
  const swallow = (e: Event) => e.preventDefault();
  const gone = () => waitFor(() => expect(screen.queryByTestId("entry-text")).toBeNull());
  let quiet: { mockRestore: () => void };
  let refuse!: (e: unknown) => void;
  const waiting = () => new Promise((_, reject) => (refuse = reject));
  beforeEach(() => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["flagged line"] } } };
    quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    window.addEventListener("error", swallow);
  });
  afterEach(() => {
    window.removeEventListener("error", swallow);
    quiet.mockRestore();
    // The page that comes next takes the mark away.
    takeHelpCardMark();
  });

  it.each([
    ["the save's own card", FLAGGED, false],
    ["the help button's card, over an ordinary save", "A calm day.", true],
  ])("%s goes on at sign-in, and the text is a draft", async (_, text, button) => {
    saveEntry.mockReturnValueOnce(waiting());
    renderEditor(ENTRY);
    type(text);
    fireEvent.click(screen.getByTestId("entry-save"));
    if (button) fireEvent.click(screen.getByTestId("editor-help"));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    refuse(ended());
    await gone();
    expect(mark()).toBe("1");
    expect(stored(EDIT_KEY)).toMatchObject({ body: text });
  });

  it.each([
    ["an ordinary save with no card", "A calm day."],
    ["a flagged one whose card is closed", FLAGGED],
  ])("%s: nothing is left for sign-in", async (_, text) => {
    saveEntry.mockReturnValueOnce(waiting());
    renderEditor(ENTRY);
    type(text);
    fireEvent.click(screen.getByTestId("entry-save"));
    if (text === FLAGGED) fireEvent.click(screen.getByTestId("safety-close"));
    refuse(ended());
    await gone();
    expect(mark()).toBeNull();
  });

  it("a delete, with the help button's card open: the same", async () => {
    deleteEntry.mockReturnValueOnce(waiting());
    renderEditor(ENTRY);
    fireEvent.click(screen.getByTestId("entry-delete"));
    fireEvent.click(screen.getByTestId("entry-delete-confirm"));
    fireEvent.click(screen.getByTestId("editor-help"));
    refuse(ended());
    // The way to sign-in is Next's own here (useDeleteEntry.ts), so in this test the editor stays; the card's mark is what counts.
    await waitFor(() => expect(mark()).toBe("1"));
  });

  it("a save answered after the wait: the same", async () => {
    saveEntry.mockReturnValueOnce(waiting());
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toBeInTheDocument();
    refuse(ended());
    await waitFor(() => expect(mark()).toBe("1"));
  });

  it("the question about a restored draft: the same", async () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ id: DRAFT_ID, body: "Half a thought", date: "2026-10-02", isMoment: false, base: null }));
    getEntry.mockReturnValueOnce(waiting());
    renderEditor();
    fireEvent.click(screen.getByTestId("editor-help"));
    refuse(ended());
    await waitFor(() => expect(mark()).toBe("1"));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  });
});

describe("EntryEditor: a leave question open as the save lands (UX, 25 Dec)", () => {
  const FLAGGED = "A flagged line.";
  let answer!: (state: unknown) => void;
  const landed = (body: string) => ({ status: "saved", entry: { ...ENTRY, body, updated_at: "2026-10-02T10:00:00Z" } });
  const question = () => screen.queryByTestId("entry-leave-dialog");
  beforeEach(() => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["flagged line"] } } };
    saveEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  });

  it("a flagged save, its card closed: the question closes by itself, on the saved entry, and leaving asks nothing", async () => {
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(question()).toBeInTheDocument();
    await act(async () => answer(landed(FLAGGED)));
    await answered();
    expect(question()).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-text")).toHaveValue(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(question()).toBeNull();
    expect(push).toHaveBeenCalledWith("/app");
  });

  it("a save that lands after the wait: the same", async () => {
    renderEditor(ENTRY);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(question()).toBeInTheDocument();
    await act(async () => answer(landed("A calm day.")));
    expect(question()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("typed on since: the question stays, as there's still something to keep", async () => {
    renderEditor(ENTRY);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    type("A calm day, and a walk.");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    await act(async () => answer(landed("A calm day.")));
    await answered();
    expect(question()).toBeInTheDocument();
  });

  it("a restored draft that turns out to be saved already: the question closes, and a flagged one's card is alone", async () => {
    let found!: (r: unknown) => void;
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ id: DRAFT_ID, body: FLAGGED, date: "2026-10-02", isMoment: false, base: null }));
    getEntry.mockReturnValueOnce(new Promise((resolve) => (found = resolve)));
    renderEditor();
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(question()).toBeInTheDocument();
    await act(async () => found({ status: "ok", entry: { ...ENTRY, id: DRAFT_ID, entry_date: "2026-10-02", body: FLAGGED } }));
    expect(question()).toBeNull();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("EntryEditor: the safety card after a failed save (UX & PM 2026-11-06)", () => {
  const FLAGGED = "Some days I want to die.";
  beforeEach(() => {
    keywords = { version: 1, languages: { en: { match: "word", phrases: ["want to die"] } } };
  });

  it("offline: the card with its numbers, the error, the text and its draft kept; closing it puts focus back in the entry", async () => {
    saveEntry.mockRejectedValue(new TypeError("Failed to fetch"));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-02" country="BR" />
      </NextIntlClientProvider>,
    );
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("safety-call-emergency")).toHaveAttribute("href", expect.stringMatching(/^tel:/));
    // The card opens at the press; the error comes with the answer.
    expect(await screen.findByTestId("entry-error")).toHaveTextContent(messages.today.errGeneric);
    expect(screen.getByTestId("entry-text")).toHaveValue(FLAGGED);
    expect(stored(NEW_KEY)).toMatchObject({ body: FLAGGED });
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveFocus());
  });

  it("each failed press shows it again", async () => {
    saveEntry.mockRejectedValue(new TypeError("Failed to fetch"));
    renderEditor();
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("safety-close"));
    await waitFor(() => expect(screen.getByTestId("entry-save")).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(saveEntry).toHaveBeenCalledTimes(2);
  });

  it("a failure the server answers: the card", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "generic" });
    renderEditor();
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(await screen.findByTestId("entry-error")).toBeInTheDocument();
  });

  it("the text that was sent is what's checked, not what was typed after", async () => {
    let answer: (state: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderEditor();
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    type(FLAGGED);
    await act(async () => answer({ status: "error", error: "generic" }));
    expect(await screen.findByTestId("entry-error")).toBeInTheDocument();
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("the wait runs out and the save fails after it: one card, closed stays closed", async () => {
    let answer: (state: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    held = true;
    try {
      renderEditor();
      type(FLAGGED);
      fireEvent.click(screen.getByTestId("entry-save"));
      fireEvent.click(screen.getByTestId("safety-close"));
      expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toHaveTextContent(messages.today.errGeneric);
      expect(screen.queryByTestId("safety-card")).toBeNull();
    } finally {
      held = false;
      await act(async () => answer({ status: "error", error: "generic" }));
    }
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("the wait runs out and the save lands after it: one card, closed stays closed", async () => {
    let answer: (state: unknown) => void = () => {};
    saveEntry.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    held = true;
    try {
      renderEditor();
      type(FLAGGED);
      fireEvent.click(screen.getByTestId("entry-save"));
      fireEvent.click(screen.getByTestId("safety-close"));
      expect(await screen.findByTestId("entry-error", {}, { timeout: 2000 })).toBeInTheDocument();
    } finally {
      held = false;
      await act(async () => answer({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: FLAGGED } }));
    }
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-text")).toHaveValue(FLAGGED);
  });

  it("nothing flagged: no card", async () => {
    saveEntry.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderEditor();
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    expect(await screen.findByTestId("entry-error")).toBeInTheDocument();
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("changed elsewhere, Use the other one: the card for the text given up, over the other version", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: { ...ENTRY, body: "Another version" } });
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    fireEvent.click(await screen.findByTestId("entry-conflict-use-other"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("entry-text")).toHaveValue("Another version");
    fireEvent.click(screen.getByTestId("safety-close"));
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveFocus());
    expect(push).not.toHaveBeenCalled();
  });

  it("Use the other one with ordinary text: no card; Cancel with flagged text: no other card than the press's", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: { ...ENTRY, body: "Another version" } });
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    fireEvent.click(await screen.findByTestId("entry-conflict-cancel"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(screen.getByTestId("entry-text")).toHaveValue(FLAGGED);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("entry-conflict-use-other"));
    await waitFor(() => expect(screen.getByTestId("entry-text")).toHaveValue("Another version"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("deleted elsewhere, Delete it: the card first, and closing it leaves; no draft comes back", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: null });
    renderEditor(ENTRY);
    type(FLAGGED);
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(screen.getByTestId("safety-close"));
    fireEvent.click(await screen.findByTestId("entry-deleted-discard"));
    expect(await screen.findByTestId("safety-card")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(push).toHaveBeenCalledWith("/app");
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("Delete it with ordinary text: leaves at once, no card", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: null });
    renderEditor(ENTRY);
    type("A calm day.");
    fireEvent.click(screen.getByTestId("entry-save"));
    fireEvent.click(await screen.findByTestId("entry-deleted-discard"));
    expect(push).toHaveBeenCalledWith("/app");
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });
});

describe("EntryEditor for screen readers (a11y pass)", () => {
  it("a heading: New entry / Edit entry", () => {
    const view = renderEditor();
    expect(screen.getByRole("heading", { level: 1, name: m.entryNewTitle })).toBeInTheDocument();
    view.unmount();
    renderEditor(ENTRY);
    expect(screen.getByRole("heading", { level: 1, name: m.entryEditTitle })).toBeInTheDocument();
  });

  it("too long → the text is invalid and described by the message; a future date → the date is", () => {
    renderEditor();
    type("x".repeat(20_001));
    expect(screen.getByTestId("entry-text")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("entry-text")).toHaveAttribute("aria-describedby", "entry-error");
    expect(screen.getByTestId("entry-date")).not.toHaveAttribute("aria-invalid");
    type("fine");
    expect(screen.getByTestId("entry-text")).not.toHaveAttribute("aria-invalid");
    fireEvent.change(screen.getByTestId("entry-date"), { target: { value: "2026-10-09" } });
    expect(screen.getByTestId("entry-date")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("entry-date")).toHaveAttribute("aria-describedby", "entry-error");
  });
});

describe("EntryEditor: leaving returns where it was opened from (decision 152)", () => {
  it("Cancel and a save go to backTo (e.g. the Timeline), not always Today", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, id: NEW_ID, entry_date: "2026-10-02", body: "Hi" } });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-02" backTo="/app/timeline" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(push).toHaveBeenLastCalledWith("/app/timeline");
    type("Hi");
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(push).toHaveBeenLastCalledWith("/app/timeline"));
  });
});

describe("EntryEditor: the date first (decision 161)", () => {
  it("the date field comes before the text, for the eye and for Tab", () => {
    renderEditor();
    const date = screen.getByTestId("entry-date");
    const text = screen.getByTestId("entry-text");
    expect(date.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("EntryEditor: writing prompts (1.1 I, decision 183)", () => {
  // 2026-10-20 is prompt17, then prompt18 (the contract's fixture).
  const renderWithPrompt = (promptDate: string | null) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-20" promptDate={promptDate} />
      </NextIntlClientProvider>,
    );
  const text = (id: string) => PROMPTS.find((p) => p.id === id)!.en;

  it("an empty entry: today's prompt, read with the text field; Another shows the next", () => {
    renderWithPrompt("2026-10-20");
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(text("prompt17"));
    expect(screen.getByTestId("entry-text")).toHaveAccessibleDescription(text("prompt17"));
    fireEvent.click(screen.getByTestId("entry-prompt-another"));
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(text("prompt18"));
    expect(screen.getByTestId("entry-prompt-another")).toHaveTextContent(messages.entry.promptAnother);
  });

  it("it's only an invitation: nothing is inserted; once there's text it stays as the question being answered, without Another (board 31b)", () => {
    renderWithPrompt("2026-10-20");
    expect(screen.getByTestId("entry-text")).toHaveValue("");
    type("Today I");
    expect(screen.getByTestId("entry-text")).toHaveValue("Today I");
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(text("prompt17"));
    expect(screen.getByTestId("entry-text")).toHaveAccessibleDescription(text("prompt17"));
    expect(screen.getByTestId("entry-prompt-another-fold")).toHaveAttribute("inert");
    // Spaces are still empty: Another is back.
    type("   ");
    expect(screen.getByTestId("entry-prompt-another-fold")).not.toHaveAttribute("inert");
  });

  it("the entry moved to another day: the prompt (and its description) go; back on its day, it returns (reviewer #83)", () => {
    renderWithPrompt("2026-10-20");
    fireEvent.change(screen.getByTestId("entry-date"), { target: { value: "2026-10-15" } });
    expect(screen.queryByTestId("entry-prompt")).toBeNull();
    expect(screen.getByTestId("entry-text")).not.toHaveAttribute("aria-describedby");
    fireEvent.change(screen.getByTestId("entry-date"), { target: { value: "2026-10-20" } });
    expect(screen.getByTestId("entry-prompt")).toBeInTheDocument();
  });

  it("no promptDate (off, or a crisis-flagged day): no prompt", () => {
    renderWithPrompt(null);
    expect(screen.queryByTestId("entry-prompt")).toBeNull();
  });
});

describe("EntryEditor: the prompt's rows while writing (the storybook's boards 31–31c, 25 Nov)", () => {
  // 2026-10-20 is prompt17, then prompt18 (the contract's fixture). library false: the free group only.
  const renderRows = (library = false) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-20" promptDate="2026-10-20" goodThingsHref="/app/write/good-things" library={library} />
      </NextIntlClientProvider>,
    );
  const daily = (id: string) => PROMPTS.find((p) => p.id === id)!.en;
  const hardDays = LIBRARY.find((g) => g.id === "hard-days")!.prompts[0].en;
  const ROWS = ["write-good-things-fold", "entry-prompt-another-fold", "entry-library-fold"];
  const folded = (testId: string) => screen.getByTestId(testId).getAttribute("data-folded") === "true" && screen.getByTestId(testId).hasAttribute("inert");
  const open = (testId: string) => screen.getByTestId(testId).getAttribute("data-folded") === "false" && !screen.getByTestId(testId).hasAttribute("inert");
  const before = (a: string, b: string) => (screen.getByTestId(a).compareDocumentPosition(screen.getByTestId(b)) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("empty (31): every row, in the board's order: Three good things, the prompt with Another, Need a prompt?, then the box", () => {
    renderRows();
    for (const row of ROWS) expect(open(row), row).toBe(true);
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(daily("prompt17"));
    expect(before("write-good-things", "entry-prompt")).toBe(true);
    expect(before("entry-prompt", "entry-library-open")).toBe(true);
    expect(before("entry-library-open", "entry-text")).toBe(true);
  });

  it("the first text (31b): the prompt stays, still read with the box, without Another; Three good things and Need a prompt? fold away, out of reach", () => {
    renderRows();
    type("Coffee with Mai");
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(daily("prompt17"));
    expect(screen.getByTestId("entry-text")).toHaveAccessibleDescription(daily("prompt17"));
    for (const row of ROWS) expect(folded(row), row).toBe(true);
    expect(screen.getByTestId("entry-library-fold")).toHaveClass("invisible");
  });

  it("emptied (spaces count as empty): every row comes back, and Another steps on again", () => {
    renderRows();
    type("Coffee");
    type("   ");
    for (const row of ROWS) expect(open(row), row).toBe(true);
    fireEvent.click(screen.getByTestId("entry-prompt-another"));
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(daily("prompt18"));
  });

  it("the question being answered is the one showing at the first text: after Another, that one", () => {
    renderRows();
    fireEvent.click(screen.getByTestId("entry-prompt-another"));
    type("Answering the next one");
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(daily("prompt18"));
  });

  it("a Hard days pick from the library (31c): Get help now under it before any text, and it stays while writing", () => {
    renderRows();
    fireEvent.click(screen.getByTestId("entry-library-open"));
    fireEvent.click(screen.getByTestId("entry-library-group-hard-days"));
    fireEvent.click(screen.getByTestId("entry-library-use"));
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(hardDays);
    expect(screen.getByTestId("entry-prompt-help")).toBeInTheDocument();
    type("Everything felt too much today.");
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(hardDays);
    expect(screen.getByTestId("entry-prompt-help")).toBeInTheDocument();
    expect(screen.getByTestId("entry-prompt-help").closest("[inert]")).toBeNull();
  });

  it("another group's pick has no help, before or while writing", () => {
    renderRows(true);
    fireEvent.click(screen.getByTestId("entry-library-open"));
    fireEvent.click(screen.getByTestId("entry-library-group-noticing"));
    fireEvent.click(screen.getByTestId("entry-library-use"));
    expect(screen.queryByTestId("entry-prompt-help")).toBeNull();
    type("Noticed the light.");
    expect(screen.queryByTestId("entry-prompt-help")).toBeNull();
  });

  it("a draft that comes back with its text answered no known prompt: no prompt line, the other rows folded; emptied, all of them back", async () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ id: DRAFT_ID, body: "Kept from before", date: "2026-10-20", isMoment: false, base: null }));
    renderRows();
    expect(screen.getByTestId("entry-text")).toHaveValue("Kept from before");
    expect(screen.queryByTestId("entry-prompt")).toBeNull();
    expect(folded("write-good-things-fold")).toBe(true);
    expect(folded("entry-library-fold")).toBe(true);
    type("");
    expect(screen.getByTestId("entry-prompt-text")).toHaveTextContent(daily("prompt17"));
    for (const row of ROWS) expect(open(row), row).toBe(true);
    await waitFor(() => expect(getEntry).toHaveBeenCalled());
  });
});

describe("EntryEditor: an emptied box keeps no draft (UX, 25 Nov)", () => {
  const flush = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("a new entry: typed and kept, then emptied: the draft goes at once, leaving doesn't ask, and the next new entry is empty", () => {
    const first = renderEditor();
    type("Qu");
    flush();
    expect(stored(NEW_KEY)).toMatchObject({ body: "Qu" });
    type("");
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    first.unmount();
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    renderEditor();
    expect(screen.getByTestId("entry-text")).toHaveValue("");
  });

  it("an edit: emptied, its draft goes at once; Cancel doesn't ask, and reopened it shows the saved text, not an empty box", () => {
    const first = renderEditor(ENTRY);
    type("Changed");
    flush();
    expect(stored(EDIT_KEY)).toMatchObject({ body: "Changed" });
    type("");
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.queryByTestId("entry-leave-dialog")).toBeNull();
    expect(push).toHaveBeenCalledWith("/app");
    first.unmount();
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    renderEditor(ENTRY);
    expect(screen.getByTestId("entry-text")).toHaveValue(ENTRY.body);
  });

  it("an emptied edit is still not saved: Save waits, as for any empty entry", () => {
    renderEditor(ENTRY);
    type("");
    expect(screen.getByTestId("entry-save")).toBeDisabled();
  });

  it("an old blank draft of an edit (kept before this) doesn't empty the box over the saved text, and it goes", () => {
    window.localStorage.setItem(EDIT_KEY, JSON.stringify({ id: ENTRY.id, body: "", date: ENTRY.entry_date, isMoment: false, base: ENTRY.updated_at }));
    renderEditor(ENTRY);
    expect(screen.getByTestId("entry-text")).toHaveValue(ENTRY.body);
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
  });

  it("emptied while a save was out: the late answer leaves no draft, not an empty one, for an edit or a new entry", async () => {
    for (const initial of [ENTRY, null]) {
      let answer: (value: unknown) => void = () => {};
      saveEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const view = renderEditor(initial);
      type("Calm, then busy.");
      fireEvent.click(screen.getByTestId("entry-save"));
      type("");
      const id = initial ? ENTRY.id : NEW_ID;
      await act(async () => answer({ status: "saved", entry: { ...ENTRY, id, entry_date: initial ? ENTRY.entry_date : "2026-10-02", body: "Calm, then busy.", updated_at: "2026-10-02T09:00:00Z" } }));
      expect(screen.getByTestId("entry-text")).toHaveValue("");
      expect(window.localStorage.getItem(initial ? EDIT_KEY : NEW_KEY)).toBeNull();
      expect(push).not.toHaveBeenCalled();
      view.unmount();
    }
  });
});

describe("EntryEditor: a new entry's draft needs text (Web Tester #83)", () => {
  const openOn = (startDate: string) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={null} newId={NEW_ID} uid="u1" today="2026-10-02" startDate={startDate} />
      </NextIntlClientProvider>,
    );

  it("only the date (or moment) changed: nothing is kept when leaving", () => {
    const { unmount } = openOn("2026-10-02");
    fireEvent.change(screen.getByTestId("entry-date"), { target: { value: "2026-09-20" } });
    fireEvent.click(screen.getByTestId("entry-moment"));
    unmount();
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
  });

  it("an old blank draft doesn't win over the day asked for (?date=)", () => {
    window.localStorage.setItem(NEW_KEY, JSON.stringify({ id: NEW_ID, body: "  ", date: "2026-09-20", isMoment: true, base: null }));
    openOn("2026-09-28");
    expect(screen.getByTestId("entry-date")).toHaveValue("2026-09-28");
    expect(screen.getByTestId("entry-moment")).not.toBeChecked();
  });

  it("with text, the draft is kept and restored as before", () => {
    const { unmount } = openOn("2026-10-02");
    type("A few words");
    unmount();
    expect(stored(NEW_KEY)).toMatchObject({ body: "A few words" });
  });
});

describe("EntryEditor: a sign-out in another tab (UX & PM 2026-11-03, option C)", () => {
  // The storage-event route (no BroadcastChannel): what another tab's write looks like here.
  const signedOutElsewhere = (uid: string, mode: "keep" | "delete") =>
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "mb:signed-out", newValue: JSON.stringify({ uid, mode }) }));
    });
  beforeEach(() => vi.stubGlobal("BroadcastChannel", undefined));
  afterEach(() => vi.unstubAllGlobals());

  it("Keep it: what's here is kept once, then nothing more is written (no autosave, unmount or unload)", async () => {
    const { unmount } = renderEditor();
    type("Kept for next time");
    signedOutElsewhere("u1", "keep");
    expect(stored(NEW_KEY)).toMatchObject({ body: "Kept for next time" });
    type("Typed after the sign-out");
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 2100));
    unmount();
    expect(stored(NEW_KEY)).toMatchObject({ body: "Kept for next time" });
  }, 5000);

  it("Delete it: what this editor holds goes too, and nothing is written back", () => {
    const { unmount } = renderEditor();
    type("Not to be kept");
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(stored(NEW_KEY)).toMatchObject({ body: "Not to be kept" });
    signedOutElsewhere("u1", "delete");
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
    type("Still typing");
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    unmount();
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
  });

  it("another user's sign-out changes nothing here", () => {
    const { unmount } = renderEditor();
    type("Mine");
    signedOutElsewhere("someone-else", "delete");
    unmount();
    expect(stored(NEW_KEY)).toMatchObject({ body: "Mine" });
  });
});

describe("EntryEditor: a save answered after a sign-out in another tab (Reviewer #147, merge note)", () => {
  beforeEach(() => vi.stubGlobal("BroadcastChannel", undefined));
  afterEach(() => vi.unstubAllGlobals());

  it("typed during the save, then signed out elsewhere (Delete it): the late answer writes nothing back", async () => {
    let answer: (value: unknown) => void = () => {};
    saveEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    renderEditor(ENTRY);
    type("Sent");
    fireEvent.click(screen.getByTestId("entry-save"));
    type("Sent, and more");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "mb:signed-out", newValue: JSON.stringify({ uid: "u1", mode: "delete" }) }));
    });
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    await act(async () => answer({ status: "saved", entry: { ...ENTRY, body: "Sent", updated_at: "2026-10-02T09:00:00Z" } }));
    expect(window.localStorage.getItem(EDIT_KEY)).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("EntryEditor: the leave dialog open when a sign-out arrives (Reviewer #147 nit)", () => {
  beforeEach(() => vi.stubGlobal("BroadcastChannel", undefined));
  afterEach(() => vi.unstubAllGlobals());

  it("Keep draft keeps nothing for the signed-out user", () => {
    renderEditor();
    type("Asked about, then signed out elsewhere");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    expect(screen.getByTestId("entry-leave-dialog")).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "mb:signed-out", newValue: JSON.stringify({ uid: "u1", mode: "delete" }) }));
    });
    fireEvent.click(screen.getByTestId("entry-keep-draft"));
    expect(window.localStorage.getItem(NEW_KEY)).toBeNull();
  });
});
