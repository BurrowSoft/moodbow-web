import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import type { TimelineDay } from "@/lib/journal/timeline";
import { helpCardOpened, takeHelpCardMark } from "@/lib/safety/helpCardShown";

// The Timeline list against a mocked loadTimeline, with a controllable
// IntersectionObserver (jsdom has none).
const loadTimeline = vi.fn();
vi.mock("./actions", () => ({ loadTimeline: (...args: unknown[]) => loadTimeline(...args) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The month header's share (decision 161) asks the month's check-ins.
const loadMonthCheckIns = vi.fn();
const loadYearCheckIns = vi.fn();
vi.mock("../insights/shareActions", () => ({ loadMonthCheckIns: (...args: unknown[]) => loadMonthCheckIns(...args), loadYearCheckIns: (...args: unknown[]) => loadYearCheckIns(...args) }));
const { TimelineList } = await import("./TimelineList");

let seeEnd: () => void = () => {};
class FakeObserver {
  constructor(private cb: IntersectionObserverCallback) {
    seeEnd = () => this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  observe() {}
  disconnect() {}
}

const CHECK_IN = { local_date: "2026-10-02", mood: 4, sleep_hours: 7.5, sleep_quality: "good" as const, exercise_minutes: 30, stress: 2, updated_at: "x" };
const ENTRY = { id: "e1", preview: "A long walk by the river.", is_moment: true, created_at: "x", updated_at: "x" };
const days: TimelineDay[] = [
  { local_date: "2026-10-02", check_in: CHECK_IN, entries: [ENTRY, { ...ENTRY, id: "e2", preview: "Later.", is_moment: false }], entry_count: 2 },
  { local_date: "2026-09-28", check_in: null, entries: [{ ...ENTRY, id: "e3", is_moment: false }], entry_count: 1 },
];
const t = messages.timeline;

const renderList = (props: Partial<React.ComponentProps<typeof TimelineList>> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TimelineList initial={days} initialDone={false} momentsOnly={false} dateLocaleTag="en-US" {...props} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  loadTimeline.mockReset();
  loadMonthCheckIns.mockReset().mockResolvedValue({ status: "ok", checkIns: [] });
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TimelineList", () => {
  it("days under month headers: the mood's dot, the date and its mood word, then the previews; no chips (decision 161)", () => {
    renderList();
    expect(screen.getByRole("heading", { name: "October 2026" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "September 2026" })).toBeInTheDocument();
    const day = screen.getByTestId("timeline-day-2026-10-02");
    expect(day).toHaveAttribute("href", "/app/timeline/2026-10-02");
    expect(day).toHaveTextContent("Fri, Oct 2");
    expect(day).toHaveTextContent(`· ${messages.today.mood4}`);
    expect(within(day).getByTestId("timeline-mood-dot")).toBeInTheDocument();
    const row = day.closest("li")!;
    // The chips live in the day view and the entry view now.
    for (const chip of ["7.5 h", "30 min", "Stress 2 of 5"]) expect(within(row).queryByText(chip)).toBeNull();
    // Opened from the Timeline (decision 152): its nav and Back lead back here.
    expect(screen.getByTestId("timeline-entry-e1")).toHaveAttribute("href", "/app/entries/e1?from=%2Fapp%2Ftimeline");
  });

  it("the whole card opens the day; each entry its own, above it; no link inside a link; the text names each (audit B)", () => {
    renderList();
    const day = screen.getByTestId("timeline-day-2026-10-02");
    const card = day.closest("li")!;
    expect(card.className).toContain("relative");
    // The day link's ::after covers the card.
    expect(day.className).toContain("after:absolute");
    expect(day.className).toContain("after:inset-0");
    const entry = screen.getByTestId("timeline-entry-e1");
    expect(card).toContainElement(entry);
    expect(entry.className).toContain("relative");
    expect(entry.className).toContain("z-10");
    expect(entry.className).toContain("min-h-11");
    expect(document.querySelectorAll("a a")).toHaveLength(0);
    expect(day).toHaveAccessibleName(/Fri, Oct 2/);
  });

  it("a moment has the ★, named 'Moment' (UX); others don't", () => {
    renderList();
    expect(within(screen.getByTestId("timeline-entry-e1")).getByRole("img", { name: messages.entry.momentBadge })).toBeInTheDocument();
    expect(within(screen.getByTestId("timeline-entry-e2")).queryByRole("img")).toBeNull();
  });

  it("a day without a check-in: an empty dashed dot, said only to screen readers", () => {
    renderList();
    const day = screen.getByTestId("timeline-day-2026-09-28");
    expect(day).toHaveTextContent("Mon, Sep 28");
    expect(within(day).getByTestId("timeline-no-checkin-dot")).toHaveAttribute("aria-hidden", "true");
    expect(within(day).getByText(messages.timeline.dayNoCheckin)).toHaveClass("sr-only");
    expect(within(day).queryByTestId("timeline-mood-dot")).toBeNull();
  });

  it("the end in view loads the next page before the last day, skipping days already shown", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [days[1], { local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }], done: true });
    renderList();
    await act(async () => seeEnd());
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toBeInTheDocument());
    expect(loadTimeline).toHaveBeenCalledWith("2026-09-28", false);
    expect(screen.getAllByTestId("timeline-day-2026-09-28")).toHaveLength(1);
    expect(screen.queryByTestId("timeline-more")).toBeNull();
  });

  it("Moments pages ask for moments", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [], done: true });
    renderList({ momentsOnly: true });
    await act(async () => seeEnd());
    expect(loadTimeline).toHaveBeenCalledWith("2026-09-28", true);
  });

  it("a failed page: the error with Try again, which loads it", async () => {
    loadTimeline.mockResolvedValueOnce({ status: "error" });
    loadTimeline.mockResolvedValueOnce({ status: "ok", days: [{ local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }], done: true });
    renderList();
    await act(async () => seeEnd());
    expect(await screen.findByRole("alert")).toHaveTextContent(messages.today.errGeneric);
    fireEvent.click(screen.getByTestId("timeline-retry"));
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toBeInTheDocument());
  });

  it("the session has ended, under an open help card: the card goes on at sign-in (UX, 25 Dec)", async () => {
    loadTimeline.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" }));
    renderList();
    const close = helpCardOpened();
    await act(async () => seeEnd());
    expect(await screen.findByTestId("timeline-retry")).toBeInTheDocument();
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe("1");
    close();
    takeHelpCardMark();
  });

  it("the same when a month's own count finds it: the list asks for those by itself (UX, 25 Dec)", async () => {
    loadMonthCheckIns.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" }));
    const close = helpCardOpened();
    renderList({ shareable: true });
    await act(async () => {});
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe("1");
    expect(screen.getByTestId("timeline-share-place-2026-10")).toBeInTheDocument();
    close();
    takeHelpCardMark();
  });

  it("Show more days pressed while a scroll load is on its way: that load moves focus when it lands, no second press (UX, after #117)", async () => {
    let land: (v: unknown) => void = () => {};
    loadTimeline.mockReturnValueOnce(new Promise((r) => (land = r)));
    renderList();
    await act(async () => seeEnd());
    const button = screen.getByTestId("timeline-load-more");
    button.focus();
    fireEvent.click(button);
    expect(loadTimeline).toHaveBeenCalledTimes(1);
    await act(async () => land({ status: "ok", days: [{ local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }], done: false }));
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toHaveFocus());
  });

  it("a scroll load lands as the last page while focus is on Show more days: focus follows to the new day, never the page", async () => {
    let land: (v: unknown) => void = () => {};
    loadTimeline.mockReturnValueOnce(new Promise((r) => (land = r)));
    renderList();
    screen.getByTestId("timeline-load-more").focus();
    await act(async () => seeEnd());
    await act(async () => land({ status: "ok", days: [{ local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }], done: true }));
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toHaveFocus());
    expect(screen.queryByTestId("timeline-load-more")).toBeNull();
  });

  it("Show more days: focus goes to the first new day, even when the button goes with the last page (a11y pass, 1.0)", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [{ local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }, { local_date: "2026-08-10", check_in: null, entries: [], entry_count: 0 }], done: true });
    renderList();
    const button = screen.getByTestId("timeline-load-more");
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toHaveFocus());
    expect(screen.queryByTestId("timeline-load-more")).toBeNull();
    expect(screen.getByTestId("timeline-loaded")).toHaveTextContent("2");
  });

  it("a load from scrolling never moves focus", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [{ local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }], done: false });
    renderList();
    const day = screen.getByTestId("timeline-day-2026-10-02");
    day.focus();
    await act(async () => seeEnd());
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toBeInTheDocument());
    expect(day).toHaveFocus();
  });

  it("Show more days that fails: focus on Try again, not the page", async () => {
    loadTimeline.mockResolvedValueOnce({ status: "error" });
    renderList();
    fireEvent.click(screen.getByTestId("timeline-load-more"));
    await waitFor(() => expect(screen.getByTestId("timeline-retry")).toHaveFocus());
  });

  it("nothing yet: the empty states (All days / Moments)", () => {
    renderList({ initial: [], initialDone: true });
    expect(screen.getByTestId("timeline-empty")).toHaveTextContent(t.timelineEmptyTitle);
    expect(screen.getByTestId("timeline-empty")).toHaveTextContent(t.timelineEmptyBody);
    cleanup();
    renderList({ initial: [], initialDone: true, momentsOnly: true });
    expect(screen.getByTestId("timeline-empty")).toHaveTextContent(t.timelineMomentsEmpty);
  });
});

// An entry deleted just before they came here can go while they look at the list: the page is read again (lib/journal/entryGone.ts).
describe("TimelineList: the page read again while the list is on screen", () => {
  const readAgain = (view: ReturnType<typeof renderList>, initial: TimelineDay[], initialDone = false) =>
    view.rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TimelineList initial={initial} initialDone={initialDone} momentsOnly={false} dateLocaleTag="en-US" />
      </NextIntlClientProvider>,
    );
  const older = { local_date: "2026-08-15", check_in: null, entries: [{ ...ENTRY, id: "e4" }], entry_count: 1 };

  it("the deleted entry goes; the days loaded further down stay, and nothing is asked again", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [older], done: true });
    const view = renderList();
    fireEvent.click(screen.getByTestId("timeline-load-more"));
    await waitFor(() => expect(screen.getByTestId("timeline-entry-e4")).toBeInTheDocument());
    readAgain(view, [{ ...days[0], entries: [days[0].entries[1]], entry_count: 1 }, days[1]]);
    expect(screen.queryByTestId("timeline-entry-e1")).toBeNull();
    expect(["e2", "e3", "e4"].filter((id) => screen.queryByTestId(`timeline-entry-${id}`))).toEqual(["e2", "e3", "e4"]);
    expect(screen.queryByTestId("timeline-more")).toBeNull();
    expect(loadTimeline).toHaveBeenCalledTimes(1);
  });

  it("a day left with nothing goes with its entry, though the days after it stay", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [older], done: true });
    const view = renderList();
    fireEvent.click(screen.getByTestId("timeline-load-more"));
    await waitFor(() => expect(screen.getByTestId("timeline-entry-e4")).toBeInTheDocument());
    // One day fewer, so the first page now reaches the next one: it's there once.
    readAgain(view, [days[0], older]);
    expect(screen.queryByTestId("timeline-day-2026-09-28")).toBeNull();
    expect(screen.getAllByTestId("timeline-day-2026-08-15")).toHaveLength(1);
  });

  it("a new day on top pushes one off the first page: that one stays, with the ones after it", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [older], done: true });
    const view = renderList();
    fireEvent.click(screen.getByTestId("timeline-load-more"));
    await waitFor(() => expect(screen.getByTestId("timeline-entry-e4")).toBeInTheDocument());
    readAgain(view, [{ local_date: "2026-10-03", check_in: null, entries: [], entry_count: 0 }, days[0]]);
    const shown = screen.getAllByTestId(/^timeline-day-2026/).map((d) => d.getAttribute("data-testid"));
    expect(shown).toEqual(["2026-10-03", "2026-10-02", "2026-09-28", "2026-08-15"].map((d) => `timeline-day-${d}`));
  });

  it("the last day of a list that ends there; then the only entry of all", () => {
    const view = renderList();
    readAgain(view, [days[0]], true);
    expect(screen.queryByTestId("timeline-day-2026-09-28")).toBeNull();
    expect(screen.queryByTestId("timeline-more")).toBeNull();
    readAgain(view, [], true);
    expect(screen.getByTestId("timeline-empty")).toHaveTextContent(t.timelineEmptyTitle);
  });
});

describe("TimelineList: more days without scrolling, and said (a11y pass)", () => {
  it("'Show more days' loads the next page; the status says how many new days came (repeats not counted)", async () => {
    loadTimeline.mockResolvedValue({ status: "ok", days: [days[1], { local_date: "2026-08-15", check_in: null, entries: [], entry_count: 0 }], done: false });
    renderList();
    const status = screen.getByTestId("timeline-loaded");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(screen.getByTestId("timeline-load-more"));
    await waitFor(() => expect(screen.getByTestId("timeline-day-2026-08-15")).toBeInTheDocument());
    expect(loadTimeline).toHaveBeenCalledWith("2026-09-28", false);
    expect(status).toHaveTextContent("1 more day loaded");
    expect(screen.queryByTestId("timeline-more")).not.toHaveAttribute("aria-busy");
  });
});

describe("TimelineList: Share this month (decision 161)", () => {
  const moods = (n: number) => ({ status: "ok", checkIns: Array.from({ length: n }, (_, i) => ({ local_date: `2026-10-${String(i + 1).padStart(2, "0")}`, mood: 3 })) });

  it("in each month header that has enough check-ins for a card; hidden (not disabled) otherwise", async () => {
    loadMonthCheckIns.mockImplementation(async (month: string) => (month === "2026-10" ? moods(5) : moods(4)));
    renderList({ shareable: true });
    const share = await screen.findByTestId("timeline-share-2026-10");
    expect(share).toHaveTextContent(messages.share.shareThisMonth);
    expect(loadMonthCheckIns).toHaveBeenCalledWith("2026-09");
    await act(async () => {});
    expect(screen.queryByTestId("timeline-share-2026-09")).toBeNull();
  });

  it("its place is kept from the first paint, invisible and never read, so nothing moves when the count arrives (CLS 0.176, 12 Nov)", async () => {
    let answer: (v: unknown) => void = () => {};
    loadMonthCheckIns.mockImplementation((month: string) => (month === "2026-10" ? new Promise((done) => (answer = done)) : Promise.resolve(moods(4))));
    renderList({ shareable: true });
    // Before the count: the same words, invisible, hidden from screen readers, not a control.
    const place = screen.getByTestId("timeline-share-place-2026-10");
    expect(place).toHaveTextContent(messages.share.shareThisMonth);
    expect(place).toHaveClass("invisible");
    expect(place).toHaveAttribute("aria-hidden", "true");
    expect(place.tagName).toBe("SPAN");
    expect(screen.queryByTestId("timeline-share-2026-10")).toBeNull();
    // Enough: the link takes its place.
    await act(async () => answer(moods(5)));
    expect(await screen.findByTestId("timeline-share-2026-10")).toBeInTheDocument();
    expect(screen.queryByTestId("timeline-share-place-2026-10")).toBeNull();
    // Not enough: the place stays, still invisible.
    expect(screen.getByTestId("timeline-share-place-2026-09")).toHaveClass("invisible");
    expect(screen.queryByTestId("timeline-share-2026-09")).toBeNull();
  });

  it("in Dec/Jan the month share offers the Year card too (1.1 J; UX: the app's entry points)", async () => {
    loadMonthCheckIns.mockResolvedValue(moods(5));
    const months = [1, 4, 8].flatMap((m) => Array.from({ length: 5 }, (_, i) => ({ local_date: `2026-${String(m).padStart(2, "0")}-0${i + 1}`, mood: 4 })));
    loadYearCheckIns.mockResolvedValue({ status: "ok", checkIns: months });
    renderList({ shareable: true, year: 2026 });
    fireEvent.click(await screen.findByTestId("timeline-share-2026-10"));
    expect(loadYearCheckIns).toHaveBeenCalledWith(2026);
    expect(await screen.findByTestId("share-type-year")).toHaveTextContent(messages.share.shareYear);
  });

  it("not where share cards are off", async () => {
    loadMonthCheckIns.mockResolvedValue(moods(10));
    renderList();
    await act(async () => {});
    expect(screen.queryByTestId("timeline-share-2026-10")).toBeNull();
    expect(loadMonthCheckIns).not.toHaveBeenCalled();
  });

  it("each month's count is asked once per list, however often it re-renders", async () => {
    loadMonthCheckIns.mockResolvedValue(moods(6));
    const view = renderList({ shareable: true });
    await screen.findByTestId("timeline-share-2026-10");
    // More days arrive (a re-render of the same list): no new ask.
    view.rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TimelineList initial={days} initialDone={false} momentsOnly={false} dateLocaleTag="en-US" shareable />
      </NextIntlClientProvider>,
    );
    await act(async () => {});
    expect(loadMonthCheckIns.mock.calls.filter(([m]) => m === "2026-10")).toHaveLength(1);
  });

  it("back on the Timeline (a new list), the count is asked again: a 5th check-in shows the link", async () => {
    loadMonthCheckIns.mockResolvedValue(moods(4));
    const view = renderList({ shareable: true });
    await act(async () => {});
    expect(screen.queryByTestId("timeline-share-2026-10")).toBeNull();
    view.unmount();
    loadMonthCheckIns.mockResolvedValue(moods(5));
    renderList({ shareable: true });
    expect(await screen.findByTestId("timeline-share-2026-10")).toBeInTheDocument();
  });
});

describe("Print this month (1.1 N)", () => {
  it("a link per month header to /app/print/YYYY-MM, only where printing is live", () => {
    renderList({ printable: true });
    expect(screen.getByTestId("timeline-print-2026-10")).toHaveAttribute("href", "/app/print/2026-10");
    expect(screen.getByTestId("timeline-print-2026-09")).toHaveTextContent(t.printMonth);
    cleanup();
    renderList();
    expect(screen.queryByTestId("timeline-print-2026-10")).toBeNull();
  });
});

describe("Print this month: the click asks for the dialog once", () => {
  it("clicking the link leaves a one-time request for that month", async () => {
    const { takePrintRequest } = await import("@/lib/journal/printOnce");
    renderList({ printable: true });
    fireEvent.click(screen.getByTestId("timeline-print-2026-10"));
    expect(takePrintRequest("2026-10")).toBe(true);
    expect(takePrintRequest("2026-10")).toBe(false);
  });

  it("a modified click (new tab or window) leaves no request", async () => {
    const { takePrintRequest } = await import("@/lib/journal/printOnce");
    renderList({ printable: true });
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      fireEvent.click(screen.getByTestId("timeline-print-2026-10"), mod);
      expect(takePrintRequest("2026-10")).toBe(false);
    }
  });
});

// Pictures (035; board 15): an entry's thumbnails under its text, a group named by their count,
// plain img from signed URLs; none, no strip.
describe("TimelineList: the pictures strip", () => {
  it("64 px thumbnails in a group named by their count; an entry without pictures has none", () => {
    const withPictures: TimelineDay[] = [{ ...days[0], entries: [{ ...ENTRY, thumbs: ["https://signed.example/a_t.jpg", "https://signed.example/b_t.jpg"] }, { ...ENTRY, id: "e2", preview: "Later.", is_moment: false }] }];
    renderList({ initial: withPictures });
    const strip = screen.getByTestId("timeline-pictures");
    expect(strip).toHaveAttribute("role", "group");
    expect(strip).toHaveAccessibleName("2 pictures");
    const imgs = within(strip).getAllByTestId("timeline-picture");
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(["https://signed.example/a_t.jpg", "https://signed.example/b_t.jpg"]);
    // The photos are content (the Reviewer): each named "Picture n of total".
    expect(imgs.map((i) => i.getAttribute("alt"))).toEqual(["Picture 1 of 2", "Picture 2 of 2"]);
    expect(screen.getAllByTestId("timeline-pictures")).toHaveLength(1);
    expect(screen.queryByTestId("timeline-pictures-more")).toBeNull();
  });

  it("more than fit in the row: the number of the others over the last one, and the group says how many there are", () => {
    const thumbs = ["a", "b", "c", "d"].map((n) => `https://signed.example/${n}_t.jpg`);
    renderList({ initial: [{ ...days[0], entries: [{ ...ENTRY, thumbs, pictures: 9 }] }] });
    const strip = screen.getByTestId("timeline-pictures");
    expect(strip).toHaveAccessibleName("9 pictures");
    const imgs = within(strip).getAllByTestId("timeline-picture");
    expect(imgs.map((i) => i.getAttribute("alt"))).toEqual(["Picture 1 of 9", "Picture 2 of 9", "Picture 3 of 9", "Picture 4 of 9"]);
    const more = screen.getByTestId("timeline-pictures-more");
    expect(more).toHaveTextContent("+5");
    expect(more.parentElement).toContainElement(imgs[3]);
    // The group has said it.
    expect(more).toHaveAttribute("aria-hidden", "true");
  });
});

describe("TimelineList: a day's tags (tags-live)", () => {
  it("as chips under the day, named Tags; a day without them shows none", () => {
    renderList({ initial: [{ ...days[0], tags: ["Walk", "Friends"] }, { ...days[1], tags: [] }] });
    const chips = screen.getByTestId("timeline-day-tags-2026-10-02");
    expect(chips).toHaveAccessibleName(messages.today.tagsLabel);
    expect(within(chips).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Walk", "Friends"]);
    expect(screen.queryByTestId("timeline-day-tags-2026-09-28")).toBeNull();
  });
});
