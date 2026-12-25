import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

// Welcome's store badge (decision 185, UX 13 Nov): Google Play's, as Home has it, once the listing is public; nothing before
// (no "coming soon" on the way into the journal), and nothing on an iPhone or iPad (UX, 25 Dec 2026). The Play link is the
// shared one, with decision 79's campaign referrer added in the browser.
let met: string[] = [];
vi.mock("@/lib/conditions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/conditions")>()),
  conditionMet: (id: string) => met.includes(id),
  pageGate: () => "shown",
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async (ns: keyof typeof messages) => (key: string) => (messages[ns] as Record<string, string>)[key],
  getMessages: async () => messages,
}));
// The help card itself is SafetyCard's (its own tests); here, only that welcome places it.
vi.mock("@/components/SafetyCard", () => ({
  GetHelpNow: ({ testId, icon, neutral, country }: { testId: string; icon?: boolean; neutral?: boolean; country: string | null }) => (
    <span data-testid={testId} data-icon={String(icon)} data-neutral={String(neutral)} data-country={String(country)} />
  ),
}));
vi.mock("@/components/Logo", () => ({ Logo: () => null }));
vi.mock("./WelcomeSlides", () => ({ WelcomeSlides: () => null }));
vi.mock("next/navigation", () => ({ notFound: () => null, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { default: WelcomePage } = await import("./page");
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "maxTouchPoints");
});

const h = messages.home;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const renderWelcome = async (ua = COMPUTER, touch = 0) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
  Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
  return render(await WelcomePage({ params: Promise.resolve({ locale: "en" }) } as PageProps<"/[locale]/welcome">));
};

describe("Welcome's store badge", () => {
  it("the listing not public: nothing at all, not even coming soon", async () => {
    met = [];
    await renderWelcome();
    expect(screen.queryByTestId("welcome-stores")).toBeNull();
  });

  it.each([
    ["an Android phone", ANDROID, 5],
    ["a computer", COMPUTER, 0],
    ["a Mac with no touch", MAC, 0],
  ])("the listing public, %s: Google Play's official badge, to the listing", async (_device, ua, touch) => {
    met = ["play-live"];
    await renderWelcome(ua, touch);
    const play = screen.getByTestId("welcome-store-play");
    expect(play).toHaveAttribute("href", "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow");
    expect(play.querySelector("img")).toHaveAttribute("src", "/badges/google-play-en.png");
    expect(play.querySelector("img")).toHaveAttribute("alt", h.storeBadgePlay);
    expect(screen.getByTestId("welcome-stores").querySelectorAll("a")).toHaveLength(1);
    // This is also what the server sends an iPhone: there the stylesheet hides it before any script runs.
    expect(screen.getByTestId("welcome-stores").parentElement).toHaveClass("contents", "supports-[-webkit-touch-callout:none]:hidden");
  });

  it.each([
    ["an iPhone", IPHONE],
    ["an iPad, which says it's a Mac", MAC],
  ])("the listing public, %s: no badge, no link to a store, and nothing after the slides", async (_device, ua) => {
    met = ["play-live"];
    const { container } = await renderWelcome(ua, 5);
    expect(screen.queryByTestId("welcome-stores")).toBeNull();
    expect(container.querySelector('a[href*="google.com"], a[href*="apple.com"]')).toBeNull();
    // The column holds the logo's box and the slides (mocked away here), and no empty box for a badge.
    expect(screen.getByTestId("welcome-column").children).toHaveLength(1);
  });
});

// Round 3, batch E (S3): help before any account on every slide, as the app's pre-account screens
// have it. The page renders it outside the slides, so slides 1–3 all carry it (e2e checks each).
describe("Welcome's help", () => {
  it("the lifebuoy, neutral, with no account's country: the request's decides", async () => {
    met = [];
    await renderWelcome();
    // The link itself (href, name, place, size) is GetHelpNow's: e2e smoke checks it on slides 1–3.
    const help = screen.getByTestId("welcome-help");
    expect(help).toHaveAttribute("data-icon", "true");
    expect(help).toHaveAttribute("data-neutral", "true");
    expect(help).toHaveAttribute("data-country", "null");
  });
});
