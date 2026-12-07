import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import fr from "@/messages/fr.json";

vi.mock("./actions", () => ({ giveConsent: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { ConsentForm } = await import("./ConsentForm");
afterEach(cleanup);

const renderIt = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ConsentForm showBack={false} />
    </NextIntlClientProvider>,
  );

describe("ConsentForm: the legal pages are in English", () => {
  it("said where they are, not where they aren't", () => {
    const view = renderIt();
    expect(screen.queryByTestId("consent-legal-english")).toBeNull();
    view.unmount();
    render(
      <NextIntlClientProvider locale="fr" messages={fr}>
        <ConsentForm showBack={false} legalInEnglish />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("consent-legal-english")).toHaveTextContent(fr.onboarding.consentLegalEnglish);
  });
});

describe("ConsentForm: no AI box (UX, 23 Nov, the AI go-live: AI consent only in Me → AI, as the app)", () => {
  it("never shown; one box, the health data one", () => {
    renderIt();
    expect(screen.queryByTestId("consent-ai")).toBeNull();
    expect(screen.queryByText(messages.ai.consentAiBody)).toBeNull();
    expect(screen.getAllByRole("checkbox")).toEqual([screen.getByTestId("consent-health")]);
  });
});

describe("ConsentForm: the box", () => {
  it("is 24 px, as Create account's (#350; UX, 19 Nov)", () => {
    renderIt();
    for (const id of ["consent-health"]) {
      const box = screen.getByTestId(id);
      expect(box.className, id).toContain("h-[24px]");
      expect(box.className, id).toContain("w-[24px]");
    }
  });
});
