import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

// Home by device (UX, 25 Dec 2026). The website offers no iPhone app: an iPhone or iPad gets the web journal, with no
// store and nothing about the app. An Android phone and a computer get Google Play's badge, 2.0's line and Meet Bo.
let met: string[] = [];
vi.mock("@/lib/conditions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/conditions")>()),
  conditionMet: (id: string) => met.includes(id),
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async (ns: keyof typeof messages) => (key: string) => (messages[ns] as Record<string, string>)[key],
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/Logo", () => ({ Logo: () => null }));
const { default: HomePage } = await import("./page");

const LIVE = ["web-journal-live", "play-live", "app-bo-two", "ai-live"];
const PLAY = "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

const h = messages.home;
const renderHome = async (ua: string, touch = 0) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
  Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
  return render(await HomePage({ params: Promise.resolve({ locale: "en" }) } as PageProps<"/[locale]">));
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "maxTouchPoints");
});

describe("Home on an iPhone or iPad", () => {
  it.each([
    ["iPhone", IPHONE],
    ["iPad, which says it's a Mac", MAC],
  ])("%s: the web journal, no store, no line about the app and no Meet Bo", async (_device, ua) => {
    met = LIVE;
    const { container } = await renderHome(ua, 5);
    expect(screen.getByTestId("home-start")).toHaveAttribute("href", "/sign-up");
    expect(screen.getByTestId("home-start")).toHaveAttribute("data-count", "cta_home_start");
    expect(screen.getByTestId("home-sign-in")).toHaveAttribute("href", "/sign-in");
    for (const id of ["home-stores", "home-store-play", "home-new-bo2", "home-meet-bo"]) expect(screen.queryByTestId(id), id).toBeNull();
    expect(container.querySelector('a[href*="google.com"], a[href*="apple.com"]')).toBeNull();
  });

  it("nothing is left where they were: the buttons follow the hero's words, and the three cards follow the free line", async () => {
    met = LIVE;
    await renderHome(IPHONE, 5);
    expect(screen.getByTestId("home-start").parentElement!.previousElementSibling).toHaveTextContent(h.heroSub);
    const free = screen.getByTestId("home-free");
    expect(screen.getByTestId("home-start").parentElement!.nextElementSibling).toBe(free);
    expect(free.nextElementSibling).toBeNull();
    expect(free.closest("section")!.nextElementSibling).toBe(screen.getByTestId("home-feature-checkIn").closest("ul"));
  });
});

describe("Home on an Android phone and a computer", () => {
  it.each([
    ["an Android phone", ANDROID, 5, PLAY],
    ["a computer (a Mac with no touch)", MAC, 0, "/sign-up"],
  ])("%s: Google Play's badge above the buttons, 2.0's line under it, and Meet Bo", async (_device, ua, touch, start) => {
    met = LIVE;
    await renderHome(ua, touch);
    const play = screen.getByTestId("home-store-play");
    expect(play).toHaveAttribute("href", PLAY);
    expect(play).toHaveAttribute("data-count", "cta_store_play");
    expect(play.querySelector("img")).toHaveAttribute("src", "/badges/google-play-en.png");
    expect(play.querySelector("img")).toHaveAttribute("alt", h.storeBadgePlay);
    expect(screen.getByTestId("home-stores").querySelectorAll("a")).toHaveLength(1);
    expect(screen.getByTestId("home-stores").compareDocumentPosition(screen.getByTestId("home-start")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("home-stores").contains(screen.getByTestId("home-new-bo2"))).toBe(true);
    expect(screen.getByTestId("home-meet-bo")).toBeInTheDocument();
    // This is also what the server sends an iPhone: there the stylesheet hides both before any script runs.
    for (const id of ["home-stores", "home-meet-bo"]) expect(screen.getByTestId(id).parentElement, id).toHaveClass("contents", "supports-[-webkit-touch-callout:none]:hidden");
    expect(screen.getByTestId("home-start")).toHaveAttribute("href", start);
  });
});
