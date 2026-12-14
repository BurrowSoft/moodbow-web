import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

// The switcher offers Thai only once thai-offered-live is met (1.1 F): a
// draft /th on a test build is reachable by its address, never offered.
let offered: ("en" | "th")[] = ["en"];
let pathname = "/help";
vi.mock("@/i18n/routing", () => ({ offeredLocales: () => offered }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => pathname,
  Link: ({ children, href, locale, ...rest }: { children: React.ReactNode; href: string; locale: string }) => (
    <a href={`/${locale}${href}`} {...rest}>
      {children}
    </a>
  ),
}));
const { LanguageSwitcher } = await import("./LanguageSwitcher");

const renderIt = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LanguageSwitcher />
    </NextIntlClientProvider>,
  );
afterEach(cleanup);

describe("LanguageSwitcher", () => {
  it("not inside the journal: Me → Language is the control there", () => {
    offered = ["en", "th"];
    for (const path of ["/app", "/app/me", "/app/timeline/2026-10-01"]) {
      pathname = path;
      const { container, unmount } = renderIt();
      expect(container, path).toBeEmptyDOMElement();
      unmount();
    }
    // A public page whose name only starts the same keeps it.
    pathname = "/app-store";
    expect(renderIt().container).not.toBeEmptyDOMElement();
    cleanup();
    pathname = "/help";
  });

  it("unmet (English only offered): no switcher at all", () => {
    offered = ["en"];
    const { container } = renderIt();
    expect(container).toBeEmptyDOMElement();
  });

  it("met: English is the current one, ไทย links to the same page in Thai", () => {
    offered = ["en", "th"];
    renderIt();
    const nav = screen.getByRole("navigation", { name: messages.common.language });
    expect(nav).toHaveTextContent("English");
    const th = screen.getByRole("link", { name: "ไทย" });
    expect(th).toHaveAttribute("href", "/th/help");
    expect(th).toHaveAttribute("lang", "th");
  });

  // 320 px at 200 % text: «Bahasa Indonesia» wrapped onto two left-aligned lines while the other names were
  // centred (the Reviewer's find, UX 14 Dec). Every name, current or link, centres its own wrapped lines, and
  // none is kept on one line (that would run past the edge).
  it("every language name centres its wrapped lines and may wrap", () => {
    offered = ["en", "th"];
    renderIt();
    const names = [...screen.getByRole("navigation", { name: messages.common.language }).children];
    expect(names).toHaveLength(2);
    for (const name of names) {
      expect(name).toHaveClass("text-center", "justify-center", "max-w-full");
      expect(name).not.toHaveClass("whitespace-nowrap");
    }
  });
});
