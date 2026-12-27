import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GetHelpNow } from "@/components/SafetyCard";
import messages from "@/messages/en.json";
import { takeHelpCardMark } from "@/lib/safety/helpCardShown";
import { CRISIS_KEYWORDS } from "@/lib/safety/keywords";
import { leaveThen } from "@/lib/ui/leaveGuard";
import { dateLine } from "@/lib/journal/today";
import type { Letter } from "@/lib/journal/letters";

const save = vi.fn();
const open = vi.fn();
const remove = vi.fn();
vi.mock("./actions", () => ({
  saveLetter: (...a: unknown[]) => save(...a),
  openLetter: (...a: unknown[]) => open(...a),
  deleteLetter: (...a: unknown[]) => remove(...a),
  letterNotNow: vi.fn(),
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
const { LettersEditor } = await import("./LettersEditor");

const m = messages.letters;
const TAG = "en-NZ";
const locked: Letter = { id: "a", body: null, writtenOn: "2026-10-09", opensOn: "2027-10-09", opened: false };
const opened: Letter = { id: "b", body: "Dear me,\nYou did it.", writtenOn: "2026-09-01", opensOn: "2026-10-01", opened: true };
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const page = (initial: Letter[] = [], write: "plus" | "locked" | "none" = "plus") =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LettersEditor initial={initial} dateLocaleTag={TAG} country="NZ" today="2026-11-10" write={write} />
    </NextIntlClientProvider>,
  );

describe("LettersEditor", () => {
  it("none yet: what it's for; Dear me, and the four choices", () => {
    page();
    expect(screen.getByTestId("letters-empty")).toHaveTextContent(m.empty);
    expect(screen.getByTestId("letter-text")).toHaveAttribute("placeholder", m.placeholder);
    expect(screen.getByRole("group", { name: m.openLabel })).toBeInTheDocument();
    for (const k of ["in1", "in3", "in6", "in12"] as const) expect(screen.getByLabelText(m[k])).toBeInTheDocument();
  });

  it("Save letter with its choice, then Saved. It opens on its day", async () => {
    save.mockReturnValueOnce(Promise.resolve({ status: "ok", letters: [{ ...locked, id: "new", opensOn: "2027-05-09" }] }));
    page();
    fireEvent.change(screen.getByTestId("letter-text"), { target: { value: "Dear me, hello." } });
    fireEvent.click(screen.getByTestId("letter-months-6"));
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    // The default reminders don't travel (a database without 033 has no p_reminders).
    expect(save).toHaveBeenCalledWith("Dear me, hello.", 6);
    expect(screen.getByTestId("letter-saved")).toHaveTextContent(m.savedLine.replace("{date}", dateLine("2027-05-09", TAG)));
    expect(screen.getByTestId("letter-text")).toHaveValue("");
  });

  it("a locked letter: only when it opens; its text isn't in the page at all", () => {
    page([locked]);
    const item = screen.getByTestId("letter");
    expect(item).toHaveTextContent(m.timelineLine.replace("{date}", dateLine("2027-10-09", TAG)));
    expect(within(item).queryByTestId("letter-body")).toBeNull();
  });

  it("Open early asks first; Keep it for later keeps it; Open now shows its text", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me,\nI hope the garden grew." }));
    page([locked]);
    fireEvent.click(screen.getByTestId("letter-open"));
    expect(screen.getByTestId("letter-open-early")).toHaveTextContent(m.earlyBody.replace("{date}", dateLine("2027-10-09", TAG)));
    fireEvent.click(screen.getByTestId("letter-keep"));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("letter-open"));
    await act(async () => fireEvent.click(screen.getByTestId("letter-open-now")));
    expect(open).toHaveBeenCalledWith("a");
    expect(screen.getByTestId("letter-body")).toHaveTextContent("I hope the garden grew.");
  });

  it("an opened letter: written on, and its text; Delete asks first", async () => {
    remove.mockReturnValueOnce(Promise.resolve({ status: "ok", letters: [] }));
    page([opened]);
    expect(screen.getByTestId("letter")).toHaveTextContent(m.cardLine.replace("{date}", dateLine("2026-09-01", TAG)));
    expect(screen.getByTestId("letter-body")).toHaveTextContent("You did it.");
    expect(screen.queryByTestId("letter-open")).toBeNull();
    fireEvent.click(screen.getByTestId("letter-delete"));
    expect(screen.getByTestId("letter-delete-confirm")).toHaveTextContent(m.deleteBody);
    await act(async () => fireEvent.click(screen.getByTestId("letter-delete-yes")));
    expect(remove).toHaveBeenCalledWith("b");
    expect(screen.queryByTestId("letter")).toBeNull();
  });

  it("there's no edit once saved", () => {
    page([locked, opened]);
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  });

  it("words the crisis list matches: the help card opens at saving, and nothing is sent about it", async () => {
    const phrase = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;
    save.mockReturnValueOnce(Promise.resolve({ status: "ok", letters: [locked] }));
    page();
    fireEvent.change(screen.getByTestId("letter-text"), { target: { value: `Dear me, ${phrase}` } });
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(save).toHaveBeenCalledWith(`Dear me, ${phrase}`, 1);
  });
});

describe("LettersEditor: the help card while a letter is being saved (UX, 25 Dec)", () => {
  const phrase = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;
  const write = async (text: string) => {
    page();
    fireEvent.change(screen.getByTestId("letter-text"), { target: { value: text } });
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
  };

  it("the save lands under the card: the focus stays where they had it", async () => {
    let answer!: (r: object) => void;
    save.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await write(`Dear me, ${phrase}`);
    screen.getByTestId("safety-close").focus();
    await act(async () => answer({ status: "ok", letters: [locked] }));
    expect(screen.getByTestId("letter-text")).toHaveValue("");
    expect(screen.getByTestId("safety-close")).toHaveFocus();
  });

  it("a delete lands under the card opened from that letter: both stay until they close the card", async () => {
    let answer!: (r: object) => void;
    remove.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    page([{ ...opened, body: `Dear me, ${phrase}` }]);
    fireEvent.click(screen.getByTestId("letter-delete"));
    fireEvent.click(screen.getByTestId("letter-delete-yes"));
    // The question can be closed while the delete is on its way, and then the letter's own help button is there to tap.
    fireEvent.click(screen.getByTestId("letter-delete-keep"));
    fireEvent.click(screen.getByTestId("letter-open-help"));
    const help = screen.getByTestId("safety-card");
    await act(async () => answer({ status: "ok", letters: [] }));
    expect(screen.getByTestId("safety-card")).toBe(help);
    await act(async () => fireEvent.click(screen.getByTestId("safety-close")));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(screen.queryByTestId("letter")).toBeNull();
  });

  it.each([
    ["with the card open: it goes on at sign-in", `Dear me, ${phrase}`, "1"],
    ["with none open: nothing is left", "Dear me, hello.", null],
  ])("the session ended, %s", async (_, text, mark) => {
    save.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" }));
    await write(text);
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe(mark);
    // The page that comes next takes it away.
    takeHelpCardMark();
  });
});

describe("LettersEditor: the open-early confirm only before its day (L2)", () => {
  it.each(["2026-11-10", "2026-11-01"])("opens on %s, today 2026-11-10: Open opens, no confirm", async (opensOn) => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me, the garden grew." }));
    page([{ ...locked, opensOn }]);
    await act(async () => fireEvent.click(screen.getByTestId("letter-open")));
    expect(screen.queryByTestId("letter-open-early")).toBeNull();
    expect(open).toHaveBeenCalledWith("a");
    expect(screen.getByTestId("letter-body")).toHaveTextContent("the garden grew.");
  });
});

describe("LettersEditor: a letter opened from Me is matched too (the Reviewer, #267)", () => {
  it("its text matches: the help card opens, and help sits above the letter", async () => {
    const phrase = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: `Dear me, ${phrase}` }));
    page([locked]);
    fireEvent.click(screen.getByTestId("letter-open"));
    await act(async () => fireEvent.click(screen.getByTestId("letter-open-now")));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    const help = screen.getByTestId("letter-open-help");
    expect(help.compareDocumentPosition(screen.getByTestId("letter-body")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("an opened letter whose text matches, shown again later: help above it every time, no card popped (L1)", () => {
    const phrase = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;
    page([{ ...opened, body: `Dear me, ${phrase}` }]);
    const help = screen.getByTestId("letter-open-help");
    expect(help.compareDocumentPosition(screen.getByTestId("letter-body")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("no match: no card, no help added", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me, the garden grew." }));
    page([locked]);
    fireEvent.click(screen.getByTestId("letter-open"));
    await act(async () => fireEvent.click(screen.getByTestId("letter-open-now")));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(screen.queryByTestId("letter-open-help")).toBeNull();
  });
});

describe("LettersEditor: letters to future you are part of Plus (1.3 §3)", () => {
  // Audit trial: #315 retired the Plus sheet (518d664), so the locked row is a link to the Plus
  // screen; #312's own test still expects the sheet (an audit finding for its day-of merge).
  it("without Plus: no editor, a locked row that links to the Plus screen; the letters still open and delete", async () => {
    open.mockReturnValueOnce(Promise.resolve({ status: "ok", body: "Dear me." }));
    page([locked, opened], "locked");
    expect(screen.queryByTestId("letter-text")).toBeNull();
    expect(screen.queryByTestId("letter-save")).toBeNull();
    expect(screen.getByTestId("letters-locked")).toHaveTextContent(m.lockedBody);
    expect(screen.getByTestId("letters-write-lock")).toHaveAttribute("href", "/app/me/plus");
    expect(screen.getAllByTestId("letter-delete")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("letter-open"));
    await act(async () => fireEvent.click(screen.getByTestId("letter-open-now")));
    expect(open).toHaveBeenCalledWith("a");
    expect(screen.getAllByTestId("letter-body")).toHaveLength(2);
  });

  it("the Plus row unreadable: neither the editor nor anything about Plus; the letters show", () => {
    page([opened], "none");
    expect(screen.queryByTestId("letter-text")).toBeNull();
    expect(screen.queryByTestId("letters-locked")).toBeNull();
    expect(document.body.textContent).not.toContain("Plus");
    expect(screen.getByTestId("letter-body")).toBeInTheDocument();
  });

  it("Plus ended while writing, its one save used: the text stays, with Copy", async () => {
    save.mockReturnValueOnce(Promise.resolve({ status: "plus_required" }));
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    page();
    fireEvent.change(screen.getByTestId("letter-text"), { target: { value: "Dear me, keep going." } });
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    expect(screen.getByTestId("letters-lapsed")).toHaveTextContent(m.lapsedBody);
    expect(screen.getByTestId("letter-text")).toHaveValue("Dear me, keep going.");
    expect(screen.queryByTestId("letters-failed")).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId("letter-copy")));
    expect(writeText).toHaveBeenCalledWith("Dear me, keep going.");
    expect(screen.getByTestId("letters-lapsed")).toHaveTextContent(m.copied);
  });
});

describe("LettersEditor: reminders and Open it, never squeezed (audit D)", () => {
  it("a heads-up's choice shows as wrapping text with the real select over it; the controls move as one group; radios 24 px", () => {
    page();
    fireEvent.click(screen.getByTestId("letter-months-12"));
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    const row = screen.getByTestId("letter-reminder");
    const label = within(row).getByTestId("letter-reminder-label");
    const select = within(row).getByTestId("letter-reminder-days") as HTMLSelectElement;
    const shown = label.querySelector('span[aria-hidden="true"]')!;
    expect(shown.textContent).toBe(select.selectedOptions[0].textContent);
    expect(select.className).toContain("absolute");
    expect(select.className).toContain("opacity-0");
    expect(label.className).toContain("basis-[10em]");
    // The ring shows on the label while the transparent select has keyboard focus (UX).
    expect(label.className).toContain("has-[select:focus-visible]:outline-2");
    // The time, switch and × are one group, so they wrap under the label together.
    const controls = within(row).getByTestId("letter-reminder-controls");
    expect(controls).toContainElement(within(row).getByTestId("letter-reminder-time"));
    expect(controls).toContainElement(within(row).getByTestId("letter-reminder-remove"));
    expect(screen.getByTestId("letter-reminder-day-label").className).toContain("basis-[10em]");
    // Changing the choice changes the shown text.
    fireEvent.change(select, { target: { value: select.options[0].value } });
    expect(within(screen.getByTestId("letter-reminder")).getByTestId("letter-reminder-label").querySelector('span[aria-hidden="true"]')!.textContent).toBe(select.options[0].textContent);
    for (const radio of screen.getAllByRole("radio")) expect(radio.className).toContain("h-6 w-6");
  });
});

describe("LettersEditor: reminders, like alarms (Vitor, 14 Nov; 033)", () => {
  it("on the day at 09:00 by default; heads-ups added, timed, switched off and removed; the app line", async () => {
    save.mockReturnValue(Promise.resolve({ status: "ok", letters: [] }));
    page();
    expect(screen.getByTestId("letter-reminder-day-on")).toBeChecked();
    expect(screen.getByTestId("letter-reminder-day-time")).toHaveValue("09:00");
    expect(screen.getByTestId("letter-reminders")).toHaveTextContent(m.remindersApp);
    fireEvent.click(screen.getByTestId("letter-months-12"));
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    expect(screen.getAllByTestId("letter-reminder")).toHaveLength(2);
    // Furthest first (board 26b v58): the 1 week row, then the 1 day row.
    fireEvent.change(screen.getAllByTestId("letter-reminder-time")[0], { target: { value: "20:30" } });
    fireEvent.click(screen.getAllByTestId("letter-reminder-on")[1]);
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    expect(screen.queryByTestId("letter-reminder-add")).toBeNull();
    // The newest (2 weeks) is now first: removed.
    fireEvent.click(screen.getAllByTestId("letter-reminder-remove")[0]);
    fireEvent.change(screen.getByTestId("letter-text"), { target: { value: "Dear me." } });
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    expect(save).toHaveBeenCalledWith("Dear me.", 12, [
      { days_before: 0, time: "09:00", on: true },
      { days_before: 1, time: "09:00", on: false },
      { days_before: 7, time: "20:30", on: true },
    ]);
  });
  it("board 26b: a heads-up's label chooses 1 day, 1 week, 2 weeks or 1 month; one that wouldn't fit, or is used, isn't offered", () => {
    page();
    // A letter opening in 1 month (2026-11-10 to 2026-12-10, 30 days): 1 month before doesn't fit.
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    // The newest row's choices: the furthest-first order puts the 1 week row first once it's added.
    const options = (i = 0) => [...screen.getAllByTestId("letter-reminder-days")[i].querySelectorAll("option")].map((o) => o.textContent);
    expect(options()).toEqual([m.remindersDay, m.remindersWeek, m.remindersTwoWeeks]);
    // Another row's choice isn't offered here.
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    expect(options()).toEqual([m.remindersWeek, m.remindersTwoWeeks]);
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    // The order on screen: furthest first, On the day last.
    expect(screen.getAllByTestId("letter-reminder-days").map((s) => (s as HTMLSelectElement).value)).toEqual(["14", "7", "1"]);
    const rows = [...screen.getByTestId("letter-reminders").querySelectorAll("[data-testid=letter-reminder], [data-testid=letter-reminder-day-time]")];
    expect(rows.at(-1)).toHaveAttribute("data-testid", "letter-reminder-day-time");
    // At 3, Add goes; the switch says its state (role="switch").
    expect(screen.queryByTestId("letter-reminder-add")).toBeNull();
    expect(screen.getAllByRole("switch")).toHaveLength(4);
  });
  it("a heads-up that no longer fits a shorter Open it: said, never sent", async () => {
    page();
    fireEvent.click(screen.getByTestId("letter-months-12"));
    fireEvent.click(screen.getByTestId("letter-reminder-add"));
    // A choice (UX, board 26b): 1 month before, which fits a year away...
    fireEvent.change(screen.getByTestId("letter-reminder-days"), { target: { value: "30" } });
    // ...but not a letter opening in 1 month (30 days): still shown, and Save says why.
    fireEvent.click(screen.getByTestId("letter-months-1"));
    fireEvent.change(screen.getByTestId("letter-text"), { target: { value: "Dear me." } });
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    expect(screen.getByTestId("letter-reminders-invalid")).toHaveTextContent(m.remindersInvalid);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("LettersEditor: leaving with a letter that isn't saved asks first (UX, 25 Dec)", () => {
  const p = messages.safetyPlan;
  const write = (text: string) => fireEvent.change(screen.getByTestId("letter-text"), { target: { value: text } });
  const question = () => screen.queryByTestId("letter-leave");
  // A link elsewhere in the page (a tab, Back). Its own listener stands in for the router: it sees the click only when it
  // wasn't held.
  const links: HTMLAnchorElement[] = [];
  const link = (href: string) => {
    const a = document.createElement("a");
    a.href = href;
    const reached = vi.fn((e: Event) => e.preventDefault());
    a.addEventListener("click", reached);
    document.body.append(a);
    links.push(a);
    return { a, reached };
  };
  afterEach(() => links.splice(0).forEach((a) => a.remove()));
  // Whether the browser would ask before the tab closes or reloads.
  const closingAsks = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  // A server action whose answer comes when the test gives it.
  const later = (action: typeof save) => {
    let answer: (result: unknown) => void = () => {};
    action.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    return (result: unknown) => act(async () => answer(result));
  };
  // Every way out, with nothing to ask.
  const leavesFreely = () => {
    const { a, reached } = link("/app/me");
    const go = vi.fn();
    fireEvent.click(a);
    act(() => leaveThen(go));
    expect(question()).toBeNull();
    expect(reached).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
    expect(closingAsks()).toBe(false);
  };

  it.each([
    ["the page's Back", "/app/me"],
    ["a tab", "/app/timeline"],
    ["an address with a filter", "/app/timeline?view=moments"],
    ["the footer's Moodbow Plus, a Help article that isn't help now", "/help/moodbow-plus"],
  ])("%s: the safety plan's question, and Leave goes where they were going", async (_, href) => {
    page();
    const { a, reached } = link(href);
    write("Dear me, hello.");
    fireEvent.click(a);
    expect(question()).toHaveAccessibleName(p.leaveTitle);
    expect(within(question()!).getAllByRole("button").map((b) => b.textContent)).toEqual([p.keepEditing, p.leave]);
    expect(reached).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("letter-leave-anyway"));
    expect(question()).toBeNull();
    await waitFor(() => expect(push).toHaveBeenCalledWith(href));
    expect(push).toHaveBeenCalledTimes(1);
    // They've answered: the browser doesn't ask again if the way there is a full page load.
    expect(closingAsks()).toBe(false);
  });

  it.each([
    ["Keep editing", () => fireEvent.click(screen.getByTestId("letter-keep-editing"))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("%s: the words stay, the focus goes back to where it was, and the next way out asks again", (_, stay) => {
    page();
    const { a, reached } = link("/app/me");
    write("Dear me, hello.");
    a.focus();
    fireEvent.click(a);
    expect(screen.getByTestId("letter-keep-editing")).toHaveFocus();
    stay();
    expect(question()).toBeNull();
    expect(a).toHaveFocus();
    expect(screen.getByTestId("letter-text")).toHaveValue("Dear me, hello.");
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(a);
    expect(question()).toBeInTheDocument();
    expect(reached).not.toHaveBeenCalled();
  });

  it("a keyboard shortcut asks too: Keep editing stays; Leave goes, once the question has closed", async () => {
    page();
    write("Dear me, hello.");
    const asking: boolean[] = [];
    const go = vi.fn(() => {
      asking.push(question() !== null);
    });
    act(() => leaveThen(go));
    expect(question()).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("letter-keep-editing"));
    expect(go).not.toHaveBeenCalled();
    act(() => leaveThen(go));
    fireEvent.click(screen.getByTestId("letter-leave-anyway"));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(asking).toEqual([false]);
    expect(push).not.toHaveBeenCalled();
  });

  it("closing or reloading the tab: the browser's own question", () => {
    page();
    write("Dear me, hello.");
    expect(closingAsks()).toBe(true);
    expect(question()).toBeNull();
  });

  it("the page's loading bar, which listens on the document, doesn't hear a click that's held", () => {
    const heard = vi.fn();
    document.addEventListener("click", heard, true);
    try {
      page();
      write("Dear me, hello.");
      fireEvent.click(link("/app/me").a);
      expect(question()).toBeInTheDocument();
      expect(heard).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("click", heard, true);
    }
  });

  it.each([
    ["nothing in the field", ""],
    ["only spaces", " \n "],
  ])("%s: no question, whatever the way out", (_, text) => {
    page();
    leavesFreely();
    write("Dear me, hello.");
    write(text);
    leavesFreely();
  });

  it("a saved letter: no question, whatever the way out", async () => {
    save.mockReturnValueOnce(Promise.resolve({ status: "ok", letters: [{ ...locked, id: "new", opensOn: "2027-05-09" }] }));
    page();
    write("Dear me, hello.");
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    expect(screen.getByTestId("letter-saved")).toHaveTextContent(m.savedLine.replace("{date}", dateLine("2027-05-09", TAG)));
    leavesFreely();
  });

  it("the help page, or a new tab (Ctrl/⌘): the link just works", () => {
    page();
    write("Dear me, hello.");
    const help = link("/help/get-help-now");
    fireEvent.click(help.a);
    const tab = link("/app/me");
    fireEvent.click(tab.a, { ctrlKey: true });
    fireEvent.click(tab.a, { metaKey: true });
    expect(question()).toBeNull();
    expect(help.reached).toHaveBeenCalledTimes(1);
    expect(tab.reached).toHaveBeenCalledTimes(2);
  });

  it("its save still out: it's on its way, so leaving doesn't ask, and only closing the tab does; the save failed: it asks", async () => {
    const answer = later(save);
    page();
    const { a, reached } = link("/app/me");
    write("Dear me, hello.");
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    fireEvent.click(a);
    expect(question()).toBeNull();
    expect(reached).toHaveBeenCalledTimes(1);
    expect(closingAsks()).toBe(true);
    await answer({ status: "error" });
    expect(screen.getByTestId("letters-failed")).toBeInTheDocument();
    fireEvent.click(a);
    expect(question()).toBeInTheDocument();
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it("typed on while its save is out: that isn't on its way, so it asks; the letter saved, the words and the question stay", async () => {
    const answer = later(save);
    page();
    write("Dear me, hello.");
    await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
    write("Dear me, hello. One more thing.");
    const { a, reached } = link("/app/me");
    fireEvent.click(a);
    expect(question()).toBeInTheDocument();
    await answer({ status: "ok", letters: [locked] });
    expect(question()).toBeInTheDocument();
    expect(screen.getByTestId("letter-text")).toHaveValue("Dear me, hello. One more thing.");
    fireEvent.click(screen.getByTestId("letter-keep-editing"));
    expect(question()).toBeNull();
    fireEvent.click(a);
    expect(question()).toBeInTheDocument();
    expect(reached).not.toHaveBeenCalled();
  });

  describe("and the help card", () => {
    const help = () =>
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <GetHelpNow country="NZ" testId="letters-get-help" neutral />
        </NextIntlClientProvider>,
      );

    it("the help button opens it at once, and while it's open nothing asks, not even for a link in it; closed, leaving asks again", () => {
      help();
      page();
      write("Dear me, hello.");
      fireEvent.click(screen.getByTestId("letters-get-help"));
      expect(screen.getByTestId("safety-card")).toBeInTheDocument();
      expect(question()).toBeNull();
      expect(screen.getByTestId("letter-text")).toHaveValue("Dear me, hello.");
      // As its My safety plan does.
      const plan = link("/app/me/safety-plan");
      fireEvent.click(plan.a);
      expect(plan.reached).toHaveBeenCalledTimes(1);
      expect(question()).toBeNull();
      expect(screen.getByTestId("safety-card")).toBeInTheDocument();
      // Chrome takes a tap on one of its phone numbers for leaving the page.
      expect(closingAsks()).toBe(false);
      fireEvent.click(screen.getByTestId("safety-close"));
      expect(closingAsks()).toBe(true);
      fireEvent.click(plan.a);
      expect(plan.reached).toHaveBeenCalledTimes(1);
      expect(question()).toBeInTheDocument();
    });

    it("one that comes while the question is open takes its place, with the focus on its title", async () => {
      const phrase = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;
      const answer = later(open);
      page([{ ...locked, opensOn: "2026-11-01" }]);
      write("Dear me, hello.");
      await act(async () => fireEvent.click(screen.getByTestId("letter-open")));
      const { a } = link("/app/me");
      a.focus();
      fireEvent.click(a);
      expect(question()).toBeInTheDocument();
      await answer({ status: "ok", body: `Dear me, ${phrase}` });
      expect(question()).toBeNull();
      expect(screen.getByTestId("safety-card")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: messages.safety.safetyTitle })).toHaveFocus();
      fireEvent.click(screen.getByTestId("safety-close"));
      expect(question()).toBeNull();
      expect(screen.getByTestId("letter-text")).toHaveValue("Dear me, hello.");
    });
  });
});
