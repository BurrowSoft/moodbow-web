import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { CHECKIN_SAVED_EVENT } from "@/lib/journal/checkInSaved";
import { TODAY_CARD_PRICE, TODAY_CARD_TRIAL } from "@/lib/ui/priceFirst";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
import { SETUP_LATER_KEY } from "@/lib/journal/setupLater";
const { SetupLaterCard, TodayPlusCard } = await import("./TodayCards");
const wrap = (ui: ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{ui}</NextIntlClientProvider>);
beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("TodayPlusCard (1.3 §6)", () => {
  it("compact (board 21): the tag, the title to the Plus screen, 7 days free over the price, and Close", () => {
    wrap(<TodayPlusCard trial price="US$59.99" date="2026-12-10" />);
    expect(screen.getByTestId("today-plus-card")).toHaveTextContent(messages.plus.label);
    // The title (Vitor 13 Dec): "Get to know yourself deeper with AI" in en, from plans/today-plus-title-copy.json.
    expect(messages.plus.todayCardTitle).toBe("Get to know yourself deeper with AI");
    expect(screen.getByTestId("today-plus-try")).toHaveTextContent(messages.plus.todayCardTitle);
    // Trial first (Vitor 13 Dec; priceFirst.ts): "7 days free", bold, in the card's main ink, then "then … a year" on its
    // own smaller line.
    expect(screen.getByTestId("today-plus-trial")).toHaveTextContent(messages.plus.trialFree);
    expect(screen.getByTestId("today-plus-trial").className).toBe(TODAY_CARD_PRICE);
    expect(screen.getByTestId("today-plus-trial").nextElementSibling).toBe(screen.getByTestId("today-plus-price"));
    expect(screen.getByTestId("today-plus-price")).toHaveTextContent(messages.plus.thenPriceYear.replace("{price}", "US$59.99"));
    expect(screen.getByTestId("today-plus-price").className).toBe(TODAY_CARD_TRIAL);
    expect(screen.getByTestId("today-plus-card")).not.toHaveTextContent(messages.plus.bannerBody);
    expect(screen.getByTestId("today-plus-try")).toHaveAttribute("href", "/app/me/plus");
    fireEvent.click(screen.getByTestId("today-plus-card-close"));
    expect(screen.queryByTestId("today-plus-card")).toBeNull();
  });
  it("the free week used: the yearly price alone, bold, no trial line (price first, unchanged)", () => {
    wrap(<TodayPlusCard trial={false} price="US$59.99" date="2026-12-10" />);
    expect(screen.getByTestId("today-plus-price")).toHaveTextContent("US$59.99 a year");
    expect(screen.getByTestId("today-plus-price").className).toBe(TODAY_CARD_PRICE);
    expect(screen.queryByTestId("today-plus-trial")).toBeNull();
  });
  it("a check-in saved here with one of the two lowest faces: gone at once; a good one keeps it", () => {
    wrap(<TodayPlusCard trial price="US$59.99" date="2026-12-10" />);
    act(() => void window.dispatchEvent(new CustomEvent(CHECKIN_SAVED_EVENT, { detail: { date: "2026-12-10", mood: 4 } })));
    expect(screen.getByTestId("today-plus-card")).toBeInTheDocument();
    act(() => void window.dispatchEvent(new CustomEvent(CHECKIN_SAVED_EVENT, { detail: { date: "2026-12-10", mood: 2 } })));
    expect(screen.queryByTestId("today-plus-card")).toBeNull();
  });
});

describe("SetupLaterCard (1.3 §6)", () => {
  it("offers Setup; Not now hides it for good on this device", () => {
    wrap(<SetupLaterCard />);
    expect(screen.getByTestId("today-setup-later-open")).toHaveAttribute("href", "/setup");
    fireEvent.click(screen.getByTestId("today-setup-later-close"));
    expect(screen.queryByTestId("today-setup-later")).toBeNull();
    expect(window.localStorage.getItem(SETUP_LATER_KEY)).toBe("1");
    cleanup();
    wrap(<SetupLaterCard />);
    expect(screen.queryByTestId("today-setup-later")).toBeNull();
  });
});

describe("TodayPlusCard in December: the compact Christmas look (board 21b)", () => {
  it("the price line first, the gold tag, the short small print with where to cancel; no body", () => {
    wrap(<TodayPlusCard trial price="€49.99" offer={{ firstYear: "€24.99", price: "€49.99" }} date="2026-12-10" />);
    const card = screen.getByTestId("today-plus-card");
    expect(card).toHaveAttribute("data-offer", "");
    expect(card).toHaveTextContent(messages.plus.offerLabel);
    expect(screen.getByTestId("today-plus-card-price")).toHaveTextContent("€24.99 for your first year, then €49.99 a year");
    expect(screen.getByTestId("today-plus-try")).toHaveTextContent(messages.plus.seePlus);
    expect(card).toHaveTextContent("Until 31 December. Cancel anytime in Me → Moodbow Plus.");
    expect(card).not.toHaveTextContent(messages.plus.offerBannerBody);
  });
});
