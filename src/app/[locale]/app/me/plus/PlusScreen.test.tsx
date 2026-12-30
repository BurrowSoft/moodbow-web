import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import aiPlan from "../../../../../../content/contracts/ai-plan.json";
import { SAVE_WAIT_MS } from "@/lib/ui/withTimeout";
import type { PlusView } from "@/lib/plus/view";
import { PRICE_LINE, SECONDARY_LINE } from "@/lib/ui/priceFirst";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { PlusScreen } = await import("./PlusScreen");
const m = messages.plus;

const show = (view: PlusView, { started = false, safetyPlan, yourWeek, aiPlans, pets, morePets, petRoom, paws, pawExtras, price = "US$59.99" }: { started?: boolean; safetyPlan?: boolean; yourWeek?: boolean; aiPlans?: boolean; pets?: boolean; morePets?: boolean; petRoom?: boolean; paws?: boolean; pawExtras?: boolean; price?: string | null } = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PlusScreen view={view} price={price} started={started} safetyPlan={safetyPlan} yourWeek={yourWeek} aiPlans={aiPlans} pets={pets} morePets={morePets} petRoom={petRoom} paws={paws} pawExtras={pawExtras} />
    </NextIntlClientProvider>,
  );
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("PlusScreen: the table scrolls, the footer never does", () => {
  it("before the trial: the price, the renewal line and one button, in the footer; no first-charge date", () => {
    show({ kind: "free", trial: true });
    const footer = screen.getByTestId("plus-footer");
    // Trial first (Vitor 13 Dec; priceFirst.ts): "7 days free" leads at the price line's size, "then … a year" under it
    // at the secondary size, the trial button (UX ruling A, 13 Dec), the renewal.
    expect(within(footer).getByTestId("plus-trial")).toHaveTextContent(m.trialFree);
    expect(within(footer).getByTestId("plus-trial").className).toContain(PRICE_LINE);
    expect(within(footer).getByTestId("plus-trial").nextElementSibling).toBe(within(footer).getByTestId("plus-price"));
    expect(within(footer).getByTestId("plus-price")).toHaveTextContent(m.thenPriceYear.replace("{price}", "US$59.99"));
    expect(within(footer).getByTestId("plus-price").className).toContain(SECONDARY_LINE);
    expect(within(footer).getByTestId("plus-renews")).toHaveTextContent(m.renews);
    // One cancel line only (Vitor 13 Dec): the renewal says "Cancel anytime"; no separate where-to-cancel line.
    expect(screen.queryByTestId("plus-cancel")).toBeNull();
    expect(screen.getByTestId("plus-screen").textContent).not.toContain(m.cancelWhere);
    expect(within(footer).getByTestId("plus-start")).toHaveTextContent(m.startTrial);
    expect(within(footer).getByTestId("plus-not-now")).toHaveAttribute("href", "/app/me");
    expect(footer.textContent).not.toMatch(/20\d\d|charged on|reminder/i);
    // The table is in its own box with a scrollbar that's always there.
    const scroll = screen.getByTestId("plus-scroll");
    expect(scroll.className).toContain("overflow-y-scroll");
    expect(scroll).toContainElement(screen.getByTestId("plus-table"));
    expect(scroll).not.toContainElement(footer);
  });

  it("your journal is free, insights are Plus (Vitor, 14 Nov): No ads first (decision 265), the rows in order, and no AI row without AI", () => {
    show({ kind: "free", trial: true });
    expect(screen.getByText(m.lead)).toBeInTheDocument();
    const order = screen.getAllByTestId(/^plus-row-/).map((r) => r.getAttribute("data-testid"));
    expect(order).toEqual(
      ["rowNoAds", "rowJournal", "rowTimeline", "rowHelp", "rowAppointment", "rowData", "rowInsights", "rowMorePatterns", "rowReview", "rowLetters", "rowExtras", "rowPdf", "rowThemes"].map((k) => `plus-row-${k}`),
    );
    // The Free column's cell: free rows are Included, Plus rows are Plus only.
    const free = (row: string) => within(within(screen.getByTestId(`plus-row-${row}`)).getAllByRole("cell")[0]);
    for (const row of ["rowNoAds", "rowJournal", "rowTimeline", "rowHelp", "rowAppointment", "rowData"]) expect(free(row).getByRole("img", { name: m.included })).toBeInTheDocument();
    for (const row of ["rowInsights", "rowMorePatterns", "rowReview", "rowLetters", "rowExtras", "rowPdf", "rowThemes"]) expect(free(row).getByRole("img", { name: m.plusOnly })).toBeInTheDocument();
    // "No ads" is ticked in both columns, the words as the app's (#319).
    const noAds = screen.getByTestId("plus-row-rowNoAds");
    expect(within(noAds).getByRole("rowheader")).toHaveTextContent(m.rowNoAds);
    expect(within(noAds).getAllByRole("img", { name: m.included })).toHaveLength(2);
    // Without AI available (yourWeek left out), the table names no AI.
    expect(screen.queryByTestId("plus-row-rowYourWeek")).toBeNull();
    expect(screen.getByTestId("plus-table").textContent).not.toMatch(/\bAI\b/);
  });

  it("Your week, the weekly AI report: one Plus row right after Insights, only while AI is available (decisions 257, 265)", () => {
    show({ kind: "free", trial: true }, { yourWeek: true });
    const order = screen.getAllByTestId(/^plus-row-/).map((r) => r.getAttribute("data-testid"));
    expect(order.indexOf("plus-row-rowYourWeek")).toBe(order.indexOf("plus-row-rowInsights") + 1);
    const row = screen.getByTestId("plus-row-rowYourWeek");
    expect(within(row).getByRole("rowheader")).toHaveTextContent(m.rowYourWeek);
    const [freeCell, plusCell] = within(row).getAllByRole("cell");
    expect(within(freeCell).getByRole("img", { name: m.plusOnly })).toBeInTheDocument();
    expect(within(plusCell).getByRole("img", { name: m.included })).toBeInTheDocument();
    cleanup();
    show({ kind: "free", trial: true }, { yourWeek: false });
    expect(screen.queryByTestId("plus-row-rowYourWeek")).toBeNull();
  });

  it("the free help row names the safety plan only once the web has it (UX, 26 Nov)", () => {
    const help = () => within(screen.getByTestId("plus-row-rowHelp")).getByRole("rowheader").textContent;
    // The page passes safety-plan-live's condition; left out, the row makes no claim.
    show({ kind: "free", trial: true });
    expect(help()).toBe(m.rowHelpNoPlan);
    expect(screen.getByTestId("plus-table").textContent).not.toMatch(/safety plan/i);
    cleanup();
    show({ kind: "free", trial: true }, { safetyPlan: false });
    expect(help()).toBe(m.rowHelpNoPlan);
    cleanup();
    show({ kind: "free", trial: true }, { safetyPlan: true });
    expect(help()).toBe(m.rowHelp);
  });

  it("the free week used: the yearly price and Start Plus", () => {
    show({ kind: "free", trial: false });
    // No free week: price first, unchanged (the yearly price at the lead size, no trial line).
    expect(screen.getByTestId("plus-price")).toHaveTextContent("US$59.99 a year");
    expect(screen.getByTestId("plus-price").className).toContain(PRICE_LINE);
    expect(screen.queryByTestId("plus-trial")).toBeNull();
    expect(screen.getByTestId("plus-renews")).toHaveTextContent(m.renews);
    expect(screen.getByTestId("plus-start")).toHaveTextContent(m.start);
  });

  it("no price from Stripe (UX, 13 Dec): no price, no trial line, no renewal, the line saying so, and Start off", () => {
    for (const trial of [true, false]) {
      const { unmount } = show({ kind: "free", trial }, { price: null });
      const footer = screen.getByTestId("plus-footer");
      expect(within(footer).getByTestId("plus-unavailable")).toHaveTextContent(m.pricesUnavailable);
      for (const id of ["plus-price", "plus-trial", "plus-renews", "plus-cancel"]) expect(within(footer).queryByTestId(id), id).toBeNull();
      expect(within(footer).getByTestId("plus-start")).toHaveTextContent(m.start);
      expect(within(footer).getByTestId("plus-start")).toBeDisabled();
      fireEvent.click(within(footer).getByTestId("plus-start"));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(footer.textContent).not.toMatch(/\d/);
      unmount();
    }
  });

  it("the button asks for Stripe's page; a failure is the generic line; no email: the line saying so", async () => {
    fetchMock.mockResolvedValueOnce({ json: async () => ({ code: "checkout_failed" }) });
    show({ kind: "free", trial: true });
    await act(async () => fireEvent.click(screen.getByTestId("plus-start")));
    expect(fetchMock).toHaveBeenCalledWith("/api/checkout/stripe", expect.objectContaining({ method: "POST", body: JSON.stringify({ locale: "en" }) }));
    expect(screen.getByTestId("plus-error")).toHaveTextContent(messages.today.errGeneric);
    fetchMock.mockResolvedValueOnce({ json: async () => ({ code: "needs_email" }) });
    await act(async () => fireEvent.click(screen.getByTestId("plus-start")));
    expect(screen.getByTestId("plus-error")).toHaveTextContent(m.needsEmail);
  });

  it("a dead connection: the button gives up at SAVE_WAIT_MS with the generic line and works again (audit D)", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));
    show({ kind: "free", trial: true });
    await act(async () => fireEvent.click(screen.getByTestId("plus-start")));
    expect(fetchMock).toHaveBeenCalledWith("/api/checkout/stripe", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(timeout).toHaveBeenCalledWith(SAVE_WAIT_MS);
    expect(screen.getByTestId("plus-error")).toHaveTextContent(messages.today.errGeneric);
    expect(screen.getByTestId("plus-start")).not.toBeDisabled();
    timeout.mockRestore();
  });

  it("has Plus: the title says so; Stripe: Manage Plus; a store: where to manage it; no price, no trial", () => {
    show({ kind: "plus", source: "stripe", daysLeft: null });
    expect(screen.getByTestId("plus-title")).toHaveTextContent(m.titleHas);
    expect(screen.getByTestId("plus-manage")).toHaveTextContent(m.manage);
    expect(screen.queryByTestId("plus-price")).toBeNull();
    expect(screen.queryByTestId("plus-start")).toBeNull();
    cleanup();
    show({ kind: "plus", source: "play", daysLeft: 3 });
    expect(screen.getByTestId("plus-manage-store")).toHaveTextContent(m.managePlay);
    cleanup();
    show({ kind: "plus", source: "apple", daysLeft: null });
    expect(screen.getByTestId("plus-manage-store")).toHaveTextContent(m.manageApple);
  });

  it("large text (the footer over 40 % of the screen): the page scrolls, the bar steps aside, only the price, the renewal line and the button stay pinned", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    // 300 of 640: over 40 % (large), under 60 % (still pinned; over it unpins, #271's rule).
    const heights: Record<string, number> = { "plus-footer": 300, "plus-scroll": 60 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { height: heights[this.getAttribute("data-testid") ?? ""] ?? 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 640);
    const { unmount } = show({ kind: "free", trial: true });
    const footer = screen.getByTestId("plus-footer");
    expect(screen.getByTestId("plus-screen")).toHaveAttribute("data-large");
    // Trial first at large text too (Vitor 13 Dec): the lead line and the price line both stay, with the button
    // naming the trial and the renewal line (the journey's 300 % rule).
    expect(within(footer).getByTestId("plus-trial")).toHaveTextContent(m.trialFree);
    expect(within(footer).getByTestId("plus-price")).toHaveTextContent(m.thenPriceYear.replace("{price}", "US$59.99"));
    expect(within(footer).getByTestId("plus-renews")).toHaveTextContent(m.renews);
    expect(within(footer).getByTestId("plus-start")).toHaveTextContent(m.startTrial);
    // Pinned (wider than a 13em column): no copy under the title.
    expect(screen.queryByTestId("plus-offer-top")).toBeNull();
    expect(within(footer).queryByTestId("plus-not-now")).toBeNull();
    expect(within(screen.getByTestId("plus-rest")).getByTestId("plus-not-now")).toBeTruthy();
    // Fixed at the bottom, with room kept under the page's end for it (its measured height).
    expect(footer.className).toContain("fixed");
    expect(document.body.style.paddingBottom).toBe("300px");
    // One scroll for the page: the table's box is no longer a scroll area of its own.
    expect(screen.getByTestId("plus-scroll")).not.toHaveAttribute("tabindex");
    expect(document.documentElement).toHaveAttribute("data-tabs-aside");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-tabs-aside");
    expect(document.body.style.paddingBottom).toBe("");
    rect.mockRestore();
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", fetchMock);
  });

  // UX 12 Nov (specs/plus.md, the app's rule too): where even the compact pinned part would leave
  // the content under 40 % (over 60 % of a short screen at large text), nothing is pinned: one
  // scroll, ending with the price, the renewal line and the button together, after Not now.
  it("large text on a short screen (the pinned part over 60 %): it unpins, and the page ends with the price, the renewal line and the button", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const heights: Record<string, number> = { "plus-footer": 300, "plus-scroll": 60 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { height: heights[this.getAttribute("data-testid") ?? ""] ?? 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 480);
    const { unmount } = show({ kind: "free", trial: true });
    const root = screen.getByTestId("plus-screen");
    const footer = screen.getByTestId("plus-footer");
    expect(root).toHaveAttribute("data-large");
    expect(root).toHaveAttribute("data-unpinned");
    expect(footer.className).not.toContain("fixed");
    expect(document.body.style.paddingBottom).toBe("");
    // The page ends with them, together, after Not now.
    for (const id of ["plus-price", "plus-renews", "plus-start"]) expect(within(footer).getByTestId(id)).toBeTruthy();
    const notNow = within(screen.getByTestId("plus-rest")).getByTestId("plus-not-now");
    expect(notNow.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.lastElementChild).toBe(footer);
    // Still one page scroll, the bar aside, as at large text.
    expect(document.documentElement).toHaveAttribute("data-tabs-aside");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-tabs-aside");
    rect.mockRestore();
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", fetchMock);
  });

  // UX, 20 Nov (#410): "under the 13em breakpoint, no pinned footer. Instead an offer block (price, the renewal line,
  // Start) sits right after the title/lead, before the feature table, so it's in view on landing at 320/300. The same
  // block repeats at the end; never Start without the price and renewal next to it." Even where the compact part
  // alone would have stayed pinned (300 of 640: under 60 %).
  it("large text on a narrow screen (a 13em column): never pinned; the price, the renewal line and Start under the title and again at the end", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const heights: Record<string, number> = { "plus-footer": 300, "plus-scroll": 60 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { height: heights[this.getAttribute("data-testid") ?? ""] ?? 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 640);
    const queries: string[] = [];
    vi.stubGlobal("matchMedia", (query: string) => {
      queries.push(query);
      return { matches: query === "(max-width: 13em)", media: query } as MediaQueryList;
    });
    show({ kind: "free", trial: true });
    const root = screen.getByTestId("plus-screen");
    const footer = screen.getByTestId("plus-footer");
    expect(queries).toContain("(max-width: 13em)");
    expect(root).toHaveAttribute("data-large");
    expect(root).toHaveAttribute("data-unpinned");
    expect(footer.className).not.toContain("fixed");
    expect(document.body.style.paddingBottom).toBe("");
    for (const id of ["plus-price", "plus-renews", "plus-start"]) expect(within(footer).getByTestId(id)).toBeTruthy();
    expect(root.lastElementChild).toBe(footer);
    // The same three right after the title and lead, before the table, with their own ids (one live region only).
    const top = screen.getByTestId("plus-offer-top");
    for (const id of ["plus-top-price", "plus-top-renews", "plus-top-start"]) expect(within(top).getByTestId(id)).toBeTruthy();
    expect(within(top).getByTestId("plus-top-price")).toHaveTextContent(within(footer).getByTestId("plus-price").textContent!);
    expect(within(top).getByTestId("plus-top-renews")).toHaveTextContent(within(footer).getByTestId("plus-renews").textContent!);
    // UX, 20 Nov (the fr re-check): title → offer → lead → table.
    const lead = screen.getByTestId("plus-lead");
    expect(lead).toHaveTextContent(m.lead);
    expect(screen.getByTestId("plus-title").compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(top.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lead.compareDocumentPosition(screen.getByTestId("plus-table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText(m.lead)).toHaveLength(1);
    rect.mockRestore();
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("large text with Plus: nothing pinned; Manage at the end of the content", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const heights: Record<string, number> = { "plus-footer": 205, "plus-scroll": 83 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { height: heights[this.getAttribute("data-testid") ?? ""] ?? 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 640);
    show({ kind: "plus", source: "stripe", daysLeft: 5 });
    expect(screen.getByTestId("plus-screen")).toHaveAttribute("data-large");
    expect(screen.queryByTestId("plus-footer")).toBeNull();
    expect(within(screen.getByTestId("plus-rest")).getByTestId("plus-manage")).toHaveTextContent(m.manage);
    rect.mockRestore();
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("a failed renewal: the state line and Update card", () => {
    show({ kind: "past_due" });
    expect(screen.getByTestId("plus-footer")).toHaveTextContent(m.pastDue);
    expect(screen.getByTestId("plus-update-card")).toHaveTextContent(m.updateCard);
  });

  it("back from Stripe before the webhook: Starting your Plus…, looking again, then a calm line after about 20 s", () => {
    vi.useFakeTimers();
    show({ kind: "free", trial: true }, { started: true });
    expect(screen.getByTestId("plus-waiting")).toHaveTextContent(m.starting);
    expect(screen.queryByTestId("plus-start")).toBeNull();
    act(() => vi.advanceTimersByTime(6_000));
    expect(refresh).toHaveBeenCalledTimes(3);
    act(() => vi.advanceTimersByTime(14_000));
    expect(screen.getByTestId("plus-waiting")).toHaveTextContent(m.onItsWay);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("PlusScreen: the close X and the Christmas offer (1.3)", () => {
  const offer = { firstYear: "€24.99", price: "€49.99" };
  const withOffer = () =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PlusScreen view={{ kind: "free", trial: true }} price="€49.99" offer={offer} started={false} />
      </NextIntlClientProvider>,
    );
  it("a close X on the title's row, named Close, back to Me (offer or not)", () => {
    show({ kind: "free", trial: true });
    expect(screen.getByTestId("plus-close")).toHaveAttribute("href", "/app/me");
    expect(screen.getByTestId("plus-close")).toHaveAccessibleName(m.close);
  });
  it("the offer: no kicker; the price line first, the strip under it, Start Plus, the renewal right under it, where to cancel; no free week, no % off", () => {
    withOffer();
    expect(screen.queryByTestId("plus-eyebrow")).toBeNull();
    const footer = screen.getByTestId("plus-footer");
    // Price first (UX, 8 Dec; priceFirst.ts): both billed amounts lead, and the button names neither the offer nor its price.
    expect(within(footer).getByTestId("plus-price")).toHaveTextContent("€24.99 for your first year, then €49.99 a year");
    expect(within(footer).getByTestId("plus-price").nextElementSibling).toBe(within(footer).getByTestId("plus-offer-strip"));
    expect(within(footer).getByTestId("plus-offer-strip")).toHaveTextContent(m.offerLabel);
    // The offer's name and its end date (UX, 8 Dec: in every layout).
    expect(within(footer).getByTestId("plus-offer-strip")).toHaveTextContent(m.offerStripBody);
    expect(m.offerStripBody).toContain("31 December");
    expect(screen.queryByTestId("plus-offer-note")).toBeNull();
    expect(within(footer).getByTestId("plus-start")).toHaveTextContent(m.start);
    expect(within(footer).getByTestId("plus-renews")).toHaveTextContent(m.renews);
    expect(within(footer).getByTestId("plus-start").nextElementSibling).toBe(within(footer).getByTestId("plus-renews"));
    // One cancel line only (Vitor 13 Dec): the renewal says "Cancel anytime"; no separate where-to-cancel line.
    expect(screen.queryByTestId("plus-cancel")).toBeNull();
    expect(screen.getByTestId("plus-screen").textContent).not.toContain(m.cancelWhere);
    expect(footer.textContent).not.toMatch(/7 days|free|%|half/i);
  });
  it("the offer at large text: the pinned footer is the price-first block only; the offer's name and end date close the content, small and muted", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    // 300 of 640: over 40 % (large), still pinned.
    const heights: Record<string, number> = { "plus-footer": 300, "plus-scroll": 60 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { height: heights[this.getAttribute("data-testid") ?? ""] ?? 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 640);
    withOffer();
    expect(screen.getByTestId("plus-screen")).toHaveAttribute("data-large");
    const footer = screen.getByTestId("plus-footer");
    expect(within(footer).getByTestId("plus-price")).toHaveTextContent("€24.99 for your first year, then €49.99 a year");
    expect(screen.queryByTestId("plus-offer-strip")).toBeNull();
    expect(footer.textContent).not.toContain(m.offerLabel);
    const note = within(screen.getByTestId("plus-rest")).getByTestId("plus-offer-note");
    expect(note).toHaveTextContent(m.offerLabel);
    expect(note).toHaveTextContent(m.offerStripBody);
    expect(note).toHaveTextContent("31 December");
    expect(note.className).toContain("text-muted");
    // No where-to-cancel line at large text either (Vitor 13 Dec).
    expect(screen.queryByTestId("plus-cancel")).toBeNull();
    rect.mockRestore();
    vi.unstubAllGlobals();
  });
  it("every language's strip names the end date", async () => {
    for (const l of ["en", "es", "fr", "de", "pt-br", "it", "th", "vi", "id"]) {
      const p = (await import(`@/messages/${l}.json`)).default.plus;
      expect(p.offerLabel, l).toBeTruthy();
      expect(p.offerStripBody, l).toMatch(/31/);
    }
  });
});

describe("PlusScreen: the footer's order, and the short screen (#271's unpin, restored)", () => {
  it("with the free week: 7 days free, the price under it, the button, then the renewal line under it", () => {
    show({ kind: "free", trial: true });
    const ids = [...screen.getByTestId("plus-footer").querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid"));
    const order = ["plus-trial", "plus-price", "plus-start", "plus-renews"].map((id) => ids.indexOf(id));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i >= 0)).toBe(true);
  });
  it("large text where even the pinned part would take over 60 % of the screen: nothing pinned (data-unpinned)", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const heights: Record<string, number> = { "plus-footer": 400, "plus-scroll": 60 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { height: heights[this.getAttribute("data-testid") ?? ""] ?? 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 640);
    const { unmount } = show({ kind: "free", trial: true });
    expect(screen.getByTestId("plus-screen")).toHaveAttribute("data-unpinned");
    expect(screen.getByTestId("plus-footer").className).not.toContain("fixed");
    expect(document.body.style.paddingBottom).toBe("");
    unmount();
    rect.mockRestore();
    vi.unstubAllGlobals();
  });

  it("the tap test (UX, 14 Nov): pinned leaves the content 40 %+, but Not now can't come out from under the pinned part at the end: nothing pinned", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    // 300 of 640 (pinned by the 60 % rule), but Not now's centre at the page's end is at 522 px,
    // under the pinned part's top at 340 px: a tap there would land on the price or Start.
    const boxes: Record<string, { top: number; height: number }> = { "plus-footer": { top: 340, height: 300 }, "plus-scroll": { top: 0, height: 60 }, "plus-not-now": { top: 500, height: 44 } };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return (boxes[this.getAttribute("data-testid") ?? ""] ?? { top: 0, height: 0 }) as DOMRect;
    });
    vi.stubGlobal("innerHeight", 640);
    const { unmount } = show({ kind: "free", trial: true });
    expect(screen.getByTestId("plus-screen")).toHaveAttribute("data-unpinned");
    expect(screen.getByTestId("plus-footer").className).not.toContain("fixed");
    unmount();
    rect.mockRestore();
    vi.unstubAllGlobals();
  });
});

// AI plans (specs/ai-plans.md §5): two rows, only while the plans are on (the page's aiPlans).
describe("the AI plans' rows", () => {
  it("off: neither row", () => {
    show({ kind: "free", trial: true }, { yourWeek: true });
    expect(screen.queryByTestId("plus-row-rowAiWeek")).toBeNull();
    expect(screen.queryByTestId("plus-row-rowAiDeeper")).toBeNull();
  });

  it("on: the app's order (#328): Insights, the weekly reflections (7 | 21), Deeper replies (Plus), then Your week", () => {
    show({ kind: "free", trial: true }, { yourWeek: true, aiPlans: true });
    const order = screen.getAllByTestId(/^plus-row-/).map((r) => r.getAttribute("data-testid"));
    expect(order).toEqual(
      ["rowNoAds", "rowJournal", "rowTimeline", "rowHelp", "rowAppointment", "rowData", "rowInsights", "rowAiWeek", "rowAiDeeper", "rowYourWeek", "rowMorePatterns", "rowReview", "rowLetters", "rowExtras", "rowPdf", "rowThemes"].map((k) => `plus-row-${k}`),
    );
    const week = screen.getByTestId("plus-row-rowAiWeek");
    expect(within(week).getByRole("rowheader")).toHaveTextContent(m.rowAiWeek);
    const [freeCell, plusCell] = within(week).getAllByRole("cell");
    // Each plan's weekly total, as the server answers it (ai-plan.json).
    expect(freeCell).toHaveTextContent(new RegExp(`^${aiPlan.states.basic.pool.total}$`));
    expect(plusCell).toHaveTextContent(new RegExp(`^${aiPlan.states.plus_thoughtful.pool.total}$`));
    expect([aiPlan.states.basic.pool.total, aiPlan.states.plus_thoughtful.pool.total]).toEqual([7, 21]);
    expect(within(week).queryByRole("img")).toBeNull();
    const deeper = screen.getByTestId("plus-row-rowAiDeeper");
    expect(within(deeper).getByRole("rowheader")).toHaveTextContent(m.rowAiDeeper);
    const [dFree, dPlus] = within(deeper).getAllByRole("cell");
    expect(within(dFree).getByRole("img", { name: m.plusOnly })).toBeInTheDocument();
    expect(within(dPlus).getByRole("img", { name: m.included })).toBeInTheDocument();
  });
});

// Moodbow 2.0's pets (UX, 14 Dec): Bo free after Your journal, the 14 others with Plus after themes, both "in the
// app"; only with the page's pets (app-bo-two and ai-live met).
describe("the 2.0 pet rows", () => {
  it("off: neither row", () => {
    show({ kind: "free", trial: true });
    expect(screen.queryByTestId("plus-row-rowBoPet")).toBeNull();
    expect(screen.queryByTestId("plus-row-rowPets")).toBeNull();
  });

  it("on: Bo free after Your journal, ticked in both; 14 pets with Plus after themes, locked on free", () => {
    show({ kind: "free", trial: true }, { pets: true });
    const order = screen.getAllByTestId(/^plus-row-/).map((r) => r.getAttribute("data-testid"));
    expect(order).toEqual(
      ["rowNoAds", "rowJournal", "rowBoPet", "rowTimeline", "rowHelp", "rowAppointment", "rowData", "rowInsights", "rowMorePatterns", "rowReview", "rowLetters", "rowExtras", "rowPdf", "rowThemes", "rowPets"].map((k) => `plus-row-${k}`),
    );
    const bo = screen.getByTestId("plus-row-rowBoPet");
    expect(within(bo).getByRole("rowheader")).toHaveTextContent(m.rowBoPet);
    for (const cell of within(bo).getAllByRole("cell")) expect(within(cell).getByRole("img", { name: m.included })).toBeInTheDocument();
    const pets = screen.getByTestId("plus-row-rowPets");
    expect(within(pets).getByRole("rowheader")).toHaveTextContent(m.rowPets);
    const [free, plus] = within(pets).getAllByRole("cell");
    expect(within(free).getByRole("img", { name: m.plusOnly })).toBeInTheDocument();
    expect(within(plus).getByRole("img", { name: m.included })).toBeInTheDocument();
    // The web has no pets: both rows say so.
    expect(m.rowBoPet).toMatch(/in the app$/);
    expect(m.rowPets).toMatch(/in the app$/);
  });

  it("with 2.2 out (morePets, app-two-two): the same row says every pet at once, without a number", () => {
    show({ kind: "free", trial: true }, { pets: true, morePets: true });
    const pets = screen.getByTestId("plus-row-rowPets");
    expect(within(pets).getByRole("rowheader")).toHaveTextContent(m.rowPetsTwoTwo);
    expect(m.rowPetsTwoTwo).toBe("Every pet at once in the app");
  });

  it("with the pets' Room out (petRoom, app-pet-room): the same row names their things and colours too", () => {
    show({ kind: "free", trial: true }, { pets: true, morePets: true, petRoom: true, paws: true });
    const pets = screen.getByTestId("plus-row-rowPets");
    expect(within(pets).getByRole("rowheader")).toHaveTextContent(m.rowPetsRoom);
    expect(m.rowPetsRoom).toBe("Every pet, thing and color in the app");
    expect(within(within(pets).getAllByRole("cell")[0]).getByTestId("plus-pets-free-paws")).toHaveTextContent(m.rowPetsFreePaws);
  });

  it("with paws live (paws-live): the pets row's Free cell says Get with paws, not the lock; Plus still ticked", () => {
    show({ kind: "free", trial: true }, { pets: true, paws: true });
    const [free, plus] = within(screen.getByTestId("plus-row-rowPets")).getAllByRole("cell");
    expect(within(free).getByTestId("plus-pets-free-paws")).toHaveTextContent(m.rowPetsFreePaws);
    expect(within(free).queryByRole("img", { name: m.plusOnly })).toBeNull();
    expect(within(plus).getByRole("img", { name: m.included })).toBeInTheDocument();
    expect(m.rowPetsFreePaws).toBe("Get with paws");
    // Only the pets row changes: Bo's row and the Plus-only rows keep their cells.
    expect(within(within(screen.getByTestId("plus-row-rowThemes")).getAllByRole("cell")[0]).getByRole("img", { name: m.plusOnly })).toBeInTheDocument();
  });

  it("with themes for paws out (pawExtras, app-paw-extras): themes and app icons get a row each; only themes' Free cell names paws", () => {
    show({ kind: "free", trial: true }, { pets: true, paws: true, pawExtras: true });
    const order = screen.getAllByTestId(/^plus-row-/).map((r) => r.getAttribute("data-testid"));
    expect(order.slice(-4)).toEqual(["rowPdf", "rowThemesOnly", "rowIcons", "rowPets"].map((k) => `plus-row-${k}`));
    const themes = screen.getByTestId("plus-row-rowThemesOnly");
    expect(within(themes).getByRole("rowheader")).toHaveTextContent(m.rowThemesOnly);
    const [free, plus] = within(themes).getAllByRole("cell");
    expect(within(free).getByTestId("plus-themes-free-paws")).toHaveTextContent(m.rowThemesFreePaws);
    expect(within(free).queryByRole("img")).toBeNull();
    expect(within(plus).getByRole("img", { name: m.included })).toBeInTheDocument();
    const icons = screen.getByTestId("plus-row-rowIcons");
    expect(within(icons).getByRole("rowheader")).toHaveTextContent(m.rowIcons);
    expect(within(within(icons).getAllByRole("cell")[0]).getByRole("img", { name: m.plusOnly })).toBeInTheDocument();
    // The web's own themes stay with Plus, so the words name the app.
    expect(m.rowThemesFreePaws).toMatch(/in the app$/);
  });

  it("without it: one row for both, and neither of the two", () => {
    show({ kind: "free", trial: true }, { pets: true, paws: true });
    expect(screen.getByTestId("plus-row-rowThemes")).toBeInTheDocument();
    for (const k of ["rowThemesOnly", "rowIcons"]) expect(screen.queryByTestId(`plus-row-${k}`)).toBeNull();
  });
});
