import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import type { CheckIn } from "@/lib/journal/checkIn";
import type { Entry } from "@/lib/journal/entry";
import { helpCardOpened, takeHelpCardMark } from "@/lib/safety/helpCardShown";

// The entry view (decision 151) against mocked actions.
const saveEntry = vi.fn();
const deleteEntry = vi.fn();
const getEntry = vi.fn();
const push = vi.fn();
const refresh = vi.fn();
vi.mock("../actions", () => ({
  saveEntry: (...args: unknown[]) => saveEntry(...args),
  deleteEntry: (...args: unknown[]) => deleteEntry(...args),
  getEntry: (...args: unknown[]) => getEntry(...args),
}));
vi.mock("../reflectActions", () => ({ reflectOnEntry: vi.fn(), deleteReflection: vi.fn() }));
// ReflectPanel reads the page again on some AI plan answers (useRouter().refresh).
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const deletePicture = vi.fn(async (_id: string) => ({ status: "ok" as const }));
vi.mock("./pictureActions", () => ({ deletePicture: (id: string) => deletePicture(id) }));
vi.mock("@/lib/journal/pictureEncode", () => ({ encodeForUpload: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { EntryScreen } = await import("./EntryScreen");
const { encodeForUpload } = await import("@/lib/journal/pictureEncode");

const ENTRY: Entry = { id: "33333333-3333-4333-8333-333333333333", entry_date: "2026-10-01", body: "Calm day.\nA walk.", is_moment: false, updated_at: "2026-10-01T20:00:00Z" };
const CHECK_IN: CheckIn = { local_date: "2026-10-01", mood: 4, sleep_hours: 7.5, sleep_quality: null, exercise_minutes: 30, stress: 2, updated_at: "2026-10-01T08:00:00Z" };
const REFLECTION = { id: "0b5f2c1e-7d3a-4e8b-9c41-2a6f8e1d3b70", body: "A gentle day. What made the walk good?", tier: "full" as const, created_at: "2026-10-01T21:00:00Z" };
const BACK = "Back to Timeline";
const m = messages.entry;
const today = messages.today;

const renderIt = (over: { checkIn?: CheckIn | null; reflect?: boolean; entry?: Entry; recall?: (1 | 6 | 12)[] } = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <EntryScreen
        entry={over.entry ?? ENTRY}
        recall={over.recall}
        checkIn={over.checkIn === undefined ? CHECK_IN : over.checkIn}
        from="/app/timeline"
        backLabel={BACK}
        dateLocaleTag="en-US"
        uid="u1"
        today="2026-10-02"
        reflect={over.reflect ? { initial: REFLECTION, balance: 600 } : null}
      />
    </NextIntlClientProvider>,
  );
const text = () => screen.getByTestId("entry-text") as HTMLTextAreaElement;
const sent = (call = 0) => Object.fromEntries((saveEntry.mock.calls[call][1] as FormData).entries());
const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

beforeEach(() => {
  saveEntry.mockReset();
  deleteEntry.mockReset();
  getEntry.mockReset();
  push.mockReset();
  refresh.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EntryScreen: the view", () => {
  it("help everywhere (audit batch H): exactly one help control, beside Back, opening the help card; editing shows the editor's one instead", () => {
    renderIt();
    const help = screen.getAllByRole("link", { name: messages.me.meGetHelpNow });
    expect(help).toHaveLength(1);
    expect(before(screen.getByTestId("nav-back"), help[0])).toBe(true);
    expect(before(help[0], screen.getByTestId("entry-moment-toggle"))).toBe(true);
    fireEvent.click(help[0]);
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    cleanup();
    renderIt();
    fireEvent.click(screen.getByTestId("entry-view-edit"));
    expect(screen.getAllByRole("link", { name: messages.me.meGetHelpNow })).toHaveLength(1);
  });

  it("top bar, date, the day's check-in, the text, Reflect, Add to this entry: in that order, also for the keyboard", () => {
    renderIt({ reflect: true });
    const back = screen.getByTestId("nav-back");
    expect(back).toHaveAttribute("aria-label", BACK);
    expect(back).toHaveAttribute("href", "/app/timeline");
    const star = screen.getByRole("button", { name: m.entryMoment });
    expect(star).toHaveAttribute("aria-pressed", "false");
    const editBtn = screen.getByRole("button", { name: m.entryEditTitle });
    expect(editBtn).toHaveAttribute("data-testid", "entry-view-edit");
    const more = screen.getByRole("button", { name: m.entryMoreActions });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Thursday, October 1, 2026");
    const strip = screen.getByTestId("entry-checkin");
    expect(strip).toHaveTextContent(today.mood4);
    expect(strip).toHaveTextContent("7.5 h");
    expect(strip).toHaveTextContent("30 min");
    expect(strip).toHaveTextContent("Stress 2 of 5");
    expect(screen.getByTestId("entry-body").textContent).toBe(ENTRY.body);
    const order = [back, star, editBtn, more, screen.getByTestId("entry-date"), strip, screen.getByTestId("entry-body"), screen.getByTestId("reflect-panel"), screen.getByTestId("entry-add-more")];
    order.slice(1).forEach((el, i) => expect(before(order[i], el)).toBe(true));
    expect(screen.getByTestId("entry-add-more")).toHaveTextContent(m.entryAddMore);
    // Viewing isn't editing: no text area until asked.
    expect(screen.queryByTestId("entry-text")).toBeNull();
  });

  it("no check-in that day: no strip (no guilt)", () => {
    renderIt({ checkIn: null });
    expect(screen.queryByTestId("entry-checkin")).toBeNull();
  });

  it("clicking the text opens the editor with the caret where it was clicked", () => {
    renderIt();
    const body = screen.getByTestId("entry-body");
    Object.assign(document, { caretPositionFromPoint: () => ({ offsetNode: body.firstChild, offset: 4 }) });
    try {
      fireEvent.click(body);
      expect(text()).toHaveFocus();
      expect(text().value).toBe(ENTRY.body);
      expect(text().selectionStart).toBe(4);
      expect(text().selectionEnd).toBe(4);
    } finally {
      delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });

  it("an entry with marks: drawn without them, and a click opens the editor at that word, stars and all", () => {
    const body = "**A calm day.**\n- a *long* walk\n- tea";
    renderIt({ entry: { ...ENTRY, body } });
    const shown = screen.getByTestId("entry-body");
    expect(shown.textContent).toBe("A calm day.\n- a long walk\n- tea");
    expect(shown.querySelector("strong")).toHaveTextContent("A calm day.");
    const [first] = [...shown.querySelectorAll("[data-testid=entry-list-line]")];
    // In front of "walk": the last piece of that line.
    Object.assign(document, { caretPositionFromPoint: () => ({ offsetNode: first.lastChild, offset: 1 }) });
    try {
      fireEvent.click(shown);
      expect(text().value).toBe(body);
      expect(text().selectionStart).toBe(body.indexOf("walk"));
    } finally {
      delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });

  it.each(["\r\n", "\r"])("an entry saved with other line ends: a click opens the editor at that word too", (end) => {
    const lines = ["**One**", "two *three*", "four five"];
    renderIt({ entry: { ...ENTRY, body: lines.join(end) } });
    const shown = screen.getByTestId("entry-body");
    expect(shown.textContent).toBe("One\ntwo three\nfour five");
    const words = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT);
    let last: Node | null = null;
    for (let n = words.nextNode(); n; n = words.nextNode()) last = n;
    Object.assign(document, { caretPositionFromPoint: () => ({ offsetNode: last, offset: last!.textContent!.indexOf("five") }) });
    try {
      fireEvent.click(shown);
      expect(text().value).toBe(lines.join("\n"));
      expect(text().selectionStart).toBe(lines.join("\n").indexOf("five"));
    } finally {
      delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });

  it("a click where the browser can't say: the caret at the end", () => {
    renderIt();
    fireEvent.click(screen.getByTestId("entry-body"));
    expect(text().selectionStart).toBe(ENTRY.body.length);
  });

  it("a click that ends a text selection doesn't open the editor (copying still works)", () => {
    renderIt();
    vi.spyOn(window, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    fireEvent.click(screen.getByTestId("entry-body"));
    expect(screen.queryByTestId("entry-text")).toBeNull();
  });

  it("Bring this back in: the card on every moment, under the text; none on an entry that isn't one; never in ⋯ (board 20, UX 14 Nov)", () => {
    const { unmount } = renderIt({ entry: { ...ENTRY, is_moment: true }, recall: [1, 12] });
    const card = screen.getByTestId("entry-recall");
    expect(before(screen.getByTestId("entry-body"), card)).toBe(true);
    expect(screen.getByTestId("entry-recall-6")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("entry-menu-recall")).toBeNull();
    unmount();
    renderIt({ recall: [1, 6, 12] });
    expect(screen.queryByTestId("entry-recall")).toBeNull();
    // Recall off (moment-recall-live): no card either.
    cleanup();
    renderIt({ entry: { ...ENTRY, is_moment: true } });
    expect(screen.queryByTestId("entry-recall")).toBeNull();
  });

  it("starring shows the card straight away, and it stays", async () => {
    vi.useFakeTimers();
    try {
      saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...ENTRY, is_moment: true, updated_at: "2026-10-02T09:00:00Z" } });
      renderIt({ recall: [1, 6, 12] });
      await act(async () => fireEvent.click(screen.getByTestId("entry-moment-toggle")));
      expect(screen.getByTestId("entry-recall")).toBeInTheDocument();
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByTestId("entry-recall")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("✎ Edit entry: one tap to the editor, caret at the end (board 20)", () => {
    renderIt();
    fireEvent.click(screen.getByTestId("entry-view-edit"));
    expect(text()).toHaveFocus();
    expect(text().value).toBe(ENTRY.body);
    expect(text().selectionStart).toBe(ENTRY.body.length);
  });

  it("⋯ holds Delete only; Escape closes it and focus goes back to ⋯", () => {
    renderIt();
    const more = screen.getByTestId("entry-more");
    expect(screen.getByTestId("entry-menu-delete")).not.toBeVisible();
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("entry-menu-delete")).toBeVisible();
    const items = document.getElementById("entry-menu")!.querySelectorAll("button");
    expect([...items].map((b) => b.textContent)).toEqual([m.entryDelete]);
    expect(screen.queryByTestId("entry-menu-edit")).toBeNull();
    fireEvent.keyDown(screen.getByTestId("entry-menu-delete"), { key: "Escape" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveFocus();
  });

  it("Cancel goes back to the view, focus on the date; Back still goes where the entry was opened from", async () => {
    renderIt();
    fireEvent.click(screen.getByTestId("entry-add-more"));
    expect(screen.getByTestId("nav-back")).toHaveAttribute("href", "/app/timeline");
    fireEvent.click(screen.getByTestId("entry-cancel"));
    await waitFor(() => expect(screen.getByTestId("entry-date")).toHaveFocus());
    expect(screen.queryByTestId("entry-text")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("Write your answer: the question quoted after the entry; Save shows the saved text in the view", async () => {
    const answered = `${ENTRY.body}\n\n“What made the walk good?”\nThe sun.`;
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...ENTRY, body: answered, updated_at: "2026-10-02T09:00:00Z" } });
    renderIt({ reflect: true });
    fireEvent.click(screen.getByRole("button", { name: messages.ai.reflectAnswer }));
    expect(text().value).toBe(`${ENTRY.body}\n\n“What made the walk good?”\n`);
    expect(text()).toHaveFocus();
    expect(text().selectionStart).toBe(text().value.length);
    fireEvent.change(text(), { target: { value: answered } });
    fireEvent.click(screen.getByTestId("entry-save"));
    await waitFor(() => expect(screen.getByTestId("entry-body").textContent).toBe(answered));
    expect(sent()).toMatchObject({ body: answered, expected_updated_at: ENTRY.updated_at });
    expect(refresh).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The reflection is still there (the view was only hidden).
    expect(screen.getByTestId("reflect-body")).toHaveTextContent(REFLECTION.body);
  });

  it("★ saves straight away; a failed save puts it back and offers Try again (decision 111)", async () => {
    saveEntry.mockResolvedValueOnce({ status: "error", error: "generic" });
    renderIt();
    const star = screen.getByTestId("entry-moment-toggle");
    await act(async () => fireEvent.click(star));
    expect(sent()).toEqual({ id: ENTRY.id, entry_date: ENTRY.entry_date, body: ENTRY.body, is_moment: "true", expected_updated_at: ENTRY.updated_at });
    expect(star).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("entry-moment-error")).toHaveAttribute("role", "alert");
    saveEntry.mockResolvedValueOnce({ status: "saved", entry: { ...ENTRY, is_moment: true, updated_at: "2026-10-02T09:00:00Z" } });
    await act(async () => fireEvent.click(screen.getByTestId("entry-moment-retry")));
    expect(sent(1).is_moment).toBe("true");
    expect(star).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("entry-moment-error")).toBeNull();
  });

  it("⋯ → Delete asks first, then deletes this entry", async () => {
    deleteEntry.mockResolvedValue({ status: "idle" });
    renderIt();
    fireEvent.click(screen.getByTestId("entry-more"));
    fireEvent.click(screen.getByTestId("entry-menu-delete"));
    expect(screen.getByTestId("entry-delete-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entry-delete-confirm"));
    await waitFor(() => expect(deleteEntry).toHaveBeenCalled());
    expect((deleteEntry.mock.calls[0][1] as FormData).get("id")).toBe(ENTRY.id);
    expect((deleteEntry.mock.calls[0][1] as FormData).get("from")).toBe("/app/timeline");
  });

  it("⋯ → Delete, then Cancel or Esc: focus is back on ⋯, never on the page (a11y pass, 1.0)", () => {
    renderIt();
    const more = screen.getByTestId("entry-more");
    for (const close of [() => fireEvent.click(screen.getByTestId("entry-delete-cancel")), () => fireEvent.keyDown(document, { key: "Escape" })]) {
      more.focus();
      fireEvent.click(more);
      fireEvent.click(screen.getByTestId("entry-menu-delete"));
      expect(screen.getByTestId("entry-delete-dialog")).toBeInTheDocument();
      close();
      expect(screen.queryByTestId("entry-delete-dialog")).toBeNull();
      expect(more).toHaveFocus();
    }
  });

  it("an unsaved draft of this entry in the browser: the editor opens with it straight away", () => {
    window.localStorage.setItem(`mb:draft-entry:u1:${ENTRY.id}`, JSON.stringify({ id: ENTRY.id, body: "Unsaved words", date: ENTRY.entry_date, isMoment: false, base: ENTRY.updated_at }));
    renderIt();
    expect(text().value).toBe("Unsaved words");
  });

  // An emptied box keeps nothing (UX, 25 Nov); a blank draft kept before that isn't one, so the
  // entry never opens on an empty box over its saved text.
  it("a blank draft of this entry (kept before 25 Nov): the entry opens as saved, and Edit shows its text", () => {
    window.localStorage.setItem(`mb:draft-entry:u1:${ENTRY.id}`, JSON.stringify({ id: ENTRY.id, body: "  ", date: ENTRY.entry_date, isMoment: false, base: ENTRY.updated_at }));
    renderIt();
    expect(screen.queryByTestId("entry-text")).toBeNull();
    fireEvent.click(screen.getByTestId("entry-add-more"));
    expect(text().value).toBe(ENTRY.body);
  });
});

describe("EntryScreen: an entry deleted on another device", () => {
  it("Delete it from the editor goes where the entry was opened from: there's nothing left to view", async () => {
    saveEntry.mockResolvedValue({ status: "error", error: "stale", latest: null });
    renderIt();
    fireEvent.click(screen.getByTestId("entry-add-more"));
    fireEvent.change(text(), { target: { value: "Still mine" } });
    await act(async () => fireEvent.click(screen.getByTestId("entry-save")));
    fireEvent.click(await screen.findByTestId("entry-deleted-discard"));
    expect(push).toHaveBeenCalledWith("/app/timeline");
  });
});

describe("EntryScreen: headings", () => {
  it("one h1 at a time: the date in the view, the editor's Edit entry while editing", () => {
    renderIt();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    fireEvent.click(screen.getByTestId("entry-add-more"));
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(m.entryEditTitle);
  });
});

describe("EntryScreen: the strip as in the mockups (decision 161)", () => {
  it("the mood's face and word, then the chips with their value dots", () => {
    renderIt();
    const strip = screen.getByTestId("entry-checkin");
    expect(strip.querySelector("[data-testid=mood-face]")).not.toBeNull();
    expect(strip).toHaveTextContent(today.mood4);
    // 7.5 h sleep → gold, 30 min → gold, stress 2 → orange.
    expect([...strip.querySelectorAll("li [data-value-colour]")].map((d) => d.getAttribute("data-value-colour"))).toEqual(["#F3C24F", "#F3C24F", "#F4A77A"]);
  });
});

// Pictures (035): unstarring a moment with pictures asks first (spec): keep them, or delete them.
describe("EntryScreen: unstarring a moment with pictures", () => {
  const MOMENT: Entry = { ...ENTRY, is_moment: true };
  const PIC = { id: "p1", width: 2048, height: 1536, created_at: "2026-10-01T20:00:00Z", full: "https://signed.example/p1.jpg", thumb: "https://signed.example/p1_t.jpg" };
  const show = () =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryScreen entry={MOMENT} checkIn={null} from="/app/timeline" backLabel={BACK} dateLocaleTag="en-US" uid="u1" today="2026-10-02" reflect={null} pictures={{ list: [PIC], plus: true }} />
      </NextIntlClientProvider>,
    );
  beforeEach(() => deletePicture.mockClear());

  it("the pictures show under the text; the ★ asks keep or delete before anything is saved", () => {
    show();
    expect(screen.getByTestId("entry-pictures")).toBeInTheDocument();
    // Plus: how many of the nine, on this entry too once its star is gone.
    expect(screen.getByTestId("entry-pictures-count")).toHaveTextContent(m.picturesOf.replace("{n}", "1"));
    fireEvent.click(screen.getByTestId("entry-moment-toggle"));
    expect(screen.getByTestId("entry-moment-pictures")).toHaveTextContent(m.momentPicturesTitle);
    expect(saveEntry).not.toHaveBeenCalled();
  });

  it("Keep them: unstarred, the pictures stay (viewable, removable; nothing new to add)", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...MOMENT, is_moment: false, updated_at: "2026-10-01T21:00:00Z" } });
    show();
    fireEvent.click(screen.getByTestId("entry-moment-toggle"));
    await act(async () => fireEvent.click(screen.getByTestId("unstar-keep-pictures")));
    expect(sent().is_moment).toBe("false");
    expect(deletePicture).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-picture")).toBeInTheDocument();
    expect(screen.queryByTestId("entry-picture-add")).toBeNull();
    expect(screen.getByTestId("entry-pictures-count")).toBeInTheDocument();
  });

  it("Delete them: each picture goes, then it's unstarred", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...MOMENT, is_moment: false, updated_at: "2026-10-01T21:00:00Z" } });
    show();
    fireEvent.click(screen.getByTestId("entry-moment-toggle"));
    await act(async () => fireEvent.click(screen.getByTestId("unstar-delete-pictures")));
    expect(deletePicture).toHaveBeenCalledWith("p1");
    expect(sent().is_moment).toBe("false");
    expect(screen.queryByTestId("entry-picture")).toBeNull();
  });

  it("Delete them while another picture goes up: the new one stays on the page, whenever it comes", async () => {
    saveEntry.mockResolvedValue({ status: "saved", entry: { ...MOMENT, is_moment: false, updated_at: "2026-10-01T21:00:00Z" } });
    vi.mocked(encodeForUpload).mockResolvedValueOnce({ full: new Blob(["f"]), thumb: new Blob(["t"]), width: 1600, height: 1200 });
    let uploaded!: () => void;
    const upload = vi.fn(() => new Promise((done) => (uploaded = () => done({ json: async () => ({ status: "ok", picture: { ...PIC, id: "p2", thumb: "https://signed.example/p2_t.jpg" } }) }))));
    vi.stubGlobal("fetch", upload);
    let deleted!: () => void;
    deletePicture.mockImplementationOnce(() => new Promise((done) => (deleted = () => done({ status: "ok" }))));
    try {
      show();
      await act(async () => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } }));
      await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByTestId("entry-moment-toggle"));
      await act(async () => fireEvent.click(screen.getByTestId("unstar-delete-pictures")));
      expect(deletePicture).toHaveBeenCalledTimes(1);
      await act(async () => uploaded());
      await waitFor(() => expect(screen.getAllByTestId("entry-picture")).toHaveLength(2));
      await act(async () => deleted());
      await waitFor(() => expect(screen.getAllByTestId("entry-picture")).toHaveLength(1));
      expect(deletePicture).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("entry-picture").querySelector("img")).toHaveAttribute("src", "https://signed.example/p2_t.jpg");
      expect(sent().is_moment).toBe("false");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Delete them, and the session has ended, under an open help card: the card goes on at sign-in (UX, 25 Dec)", async () => {
    deletePicture.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" }));
    show();
    fireEvent.click(screen.getByTestId("entry-moment-toggle"));
    let close!: () => void;
    act(() => {
      close = helpCardOpened();
    });
    await act(async () => fireEvent.click(screen.getByTestId("unstar-delete-pictures")));
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe("1");
    expect(screen.getByTestId("entry-moment-error")).toBeInTheDocument();
    act(close);
    takeHelpCardMark();
  });

  it("a picture that won't delete: still a moment, and it says so", async () => {
    deletePicture.mockResolvedValueOnce({ status: "error" } as never);
    show();
    fireEvent.click(screen.getByTestId("entry-moment-toggle"));
    await act(async () => fireEvent.click(screen.getByTestId("unstar-delete-pictures")));
    expect(saveEntry).not.toHaveBeenCalled();
    expect(screen.getByTestId("entry-moment-error")).toBeInTheDocument();
  });
});
