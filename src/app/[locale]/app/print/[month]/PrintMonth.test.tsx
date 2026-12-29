import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import type { PrintDay } from "@/lib/journal/printMonth";
import { askToPrint } from "@/lib/journal/printOnce";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
const { PrintMonth } = await import("./PrintMonth");

const t = messages.timeline;
const TITLE = "October 2026";
const DAYS: PrintDay[] = [
  { date: "2026-10-01", checkIn: { local_date: "2026-10-01", mood: 4, sleep_hours: 7.5, exercise_minutes: 0, stress: 2 }, entries: [] },
  {
    date: "2026-10-03",
    checkIn: null,
    entries: [
      { id: "a", body: "A long walk.\nThen tea.", isMoment: true },
      { id: "b", body: "Evening.", isMoment: false },
    ],
  },
];
const renderIt = (days = DAYS) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PrintMonth month="2026-10" title={TITLE} days={days} dateLocaleTag="en-GB" />
    </NextIntlClientProvider>,
  );
const print = vi.fn();
const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(null))));

beforeEach(() => {
  print.mockReset();
  vi.stubGlobal("print", print);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PrintMonth (1.1 N)", () => {
  it("arriving from the link: the print dialog opens once; a refresh or Back (the request taken) doesn't", async () => {
    askToPrint("2026-10");
    renderIt();
    await frame();
    expect(print).toHaveBeenCalledTimes(1);
    cleanup();
    renderIt();
    await frame();
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("opened any other way: no dialog until the visible Print button", async () => {
    askToPrint("2026-09");
    renderIt();
    await frame();
    expect(print).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.printMonth }));
    expect(print).toHaveBeenCalledTimes(1);
    // Hidden on paper.
    expect(screen.getByTestId("print-button").className).toContain("print:hidden");
  });

  it("the month's title, each day with the mood word, the values in words, ★ and the full text", () => {
    renderIt();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("October 2026");
    const first = screen.getByTestId("print-day-2026-10-01");
    expect(first).toHaveTextContent(messages.today.mood4);
    expect(first.querySelector("[data-testid=print-values]")).toHaveTextContent(`7.5 h · ${messages.today.exerciseNone} · Stress 2 of 5`);
    const third = screen.getByTestId("print-day-2026-10-03");
    expect(third.querySelector("[data-testid=moment-star]")).not.toBeNull();
    expect(screen.getAllByTestId("print-entry").map((p) => p.textContent)).toEqual(["A long walk.\nThen tea.", "Evening."]);
    // A long word or link wraps rather than running off the page (Reviewer, #274).
    expect(screen.getAllByTestId("print-entry").every((p) => p.className.includes("[overflow-wrap:anywhere]"))).toBe(true);
  });

  it("an entry's bold, italics and lists are drawn, never their stars", () => {
    renderIt([{ date: "2026-10-03", checkIn: null, entries: [{ id: "a", body: "**Shop**\n- *milk*\n12. tea", isMoment: false }] }]);
    const entry = screen.getByTestId("print-entry");
    expect(entry.textContent).toBe("Shop\n- milk\n12. tea");
    expect(entry.querySelector("strong")).toHaveTextContent("Shop");
    // Each list line in a block of its own, which a page's end may cut (no inline block: it can't be cut).
    expect([...entry.querySelectorAll("[data-testid=entry-list-line]")].map((l) => l.className)).toEqual(["block", "block"]);
  });

  it("a list is one on paper too, whatever its line ends were saved as", () => {
    renderIt([{ date: "2026-10-03", checkIn: null, entries: [{ id: "a", body: "Shop\r- milk", isMoment: false }] }]);
    expect(screen.getByTestId("entry-list-line")).toHaveTextContent("- milk");
    expect(screen.getByTestId("print-entry").textContent).toBe("Shop\n- milk");
  });

  it("a long day may run over a page break; its date, mood and values stay together, with its text (Web Tester P2)", () => {
    renderIt();
    const day = screen.getByTestId("print-day-2026-10-01");
    expect(day.className).not.toContain("break-inside-avoid");
    const head = day.querySelector("[data-testid=print-day-head]")!;
    expect(head.className).toContain("break-inside-avoid-page");
    expect(head.className).toContain("break-after-avoid-page");
    expect(head.querySelector("h2")).toHaveTextContent(messages.today.mood4);
    expect(head.querySelector("[data-testid=print-values]")).not.toBeNull();
  });

  it("the footer for every page reads Moodbow · month", () => {
    renderIt();
    expect(screen.getByTestId("print-footer")).toHaveTextContent("Moodbow · October 2026");
  });

  it("nothing this month: the empty line", () => {
    renderIt([]);
    expect(screen.getByTestId("print-empty")).toHaveTextContent(t.printEmpty);
  });
});

describe("PrintMonth: help on screen", () => {
  it("first, above the title and every day; hidden on paper", () => {
    renderIt();
    const help = screen.getByTestId("print-get-help");
    expect(help.compareDocumentPosition(screen.getByTestId("print-day-2026-10-01")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(help.compareDocumentPosition(screen.getByTestId("print-button")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(help.closest('[class~="print:hidden"]')).not.toBeNull();
  });
});
