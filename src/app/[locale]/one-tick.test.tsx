import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import es from "@/messages/es.json";
import ptBr from "@/messages/pt-br.json";
import de from "@/messages/de.json";
import itMessages from "@/messages/it.json";
import th from "@/messages/th.json";

// 1.4.4 A1 (decision 269), behind one-tick-live: Create account and Consent with the one-tick consent
// (OneTickConsent). The action's answer is set directly, as in auth-forms.test.tsx; the actions are
// tested in onboarding.test.ts.
let state: Record<string, unknown> = { status: "idle" };
let pending = false;
const dispatch = vi.fn();
vi.mock("react", async (orig) => {
  const React = await orig<typeof import("react")>();
  return { ...React, useActionState: () => [state, (...args: unknown[]) => dispatch(...args), pending] };
});
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("./sign-up/actions", () => ({ signUpFlow: vi.fn() }));
vi.mock("./consent/actions", () => ({ giveConsent: vi.fn() }));
const { SignUpForm } = await import("./sign-up/SignUpForm");
const { ConsentForm } = await import("./consent/ConsentForm");

const o = en.onboarding;
const wrap = (ui: ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  state = { status: "idle" };
  pending = false;
  dispatch.mockReset();
});
afterEach(cleanup);

// What both forms show: the notice (the operator first), one unticked box, the button, the legal line with its links.
function expectOneTick(button: string, legal: string) {
  expect(screen.getByTestId("consent-notice")).toHaveTextContent(`${o.oneTickOperator} ${o.oneTickNotice}`);
  for (const id of ["consent-privacy", "consent-age", "consent-ai", "signup-summary", "one-tick-error"]) expect(screen.queryByTestId(id), id).toBeNull();
  const box = screen.getByTestId("consent-health");
  expect(box).not.toBeChecked();
  expect(screen.getByLabelText(o.oneTickHealth)).toBe(box);
  const submit = screen.getByTestId(button);
  expect(submit).toBeEnabled();
  const line = screen.getByTestId("one-tick-legal");
  expect(line.textContent).toBe(
    legal
      .replace(/<terms>(.*?)<\/terms>/, `$1 ${en.common.opensInNewTab}`)
      .replace(/<privacy>(.*?)<\/privacy>/, `$1 ${en.common.opensInNewTab}`),
  );
  for (const [id, href, name] of [["consent-read-terms", "/terms", "Terms"], ["consent-read-privacy", "/privacy", "Privacy Policy"]]) {
    const link = screen.getByTestId(id);
    expect(line).toContainElement(link);
    expect(link).toHaveAttribute("href", href);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.textContent).toBe(`${name} ${en.common.opensInNewTab}`);
  }
  // Notice, box, button, then the line under the button.
  expect(before(screen.getByTestId("consent-notice"), box)).toBe(true);
  expect(before(box, submit)).toBe(true);
  expect(before(submit, line)).toBe(true);
}

// Used without the tick: the error under the box, tied to it, focus on it, and nothing sent. Ticked: sent.
// (React's form action cancels the native submit event either way, so "sent" is the action being dispatched.)
async function expectTickChecked(button: string) {
  const box = screen.getByTestId("consent-health");
  const form = screen.getByTestId(button).closest("form")!;
  fireEvent.submit(form);
  expect(dispatch).not.toHaveBeenCalled();
  const error = screen.getByTestId("one-tick-error");
  expect(error).toHaveTextContent(o.oneTickError);
  expect(error).toHaveAttribute("role", "alert");
  expect(error.id).toBe("one-tick-error");
  expect(box).toHaveAttribute("aria-invalid", "true");
  expect(box).toHaveAttribute("aria-describedby", "one-tick-error");
  expect(box).toHaveFocus();
  expect(before(box, error) && before(error, screen.getByTestId(button))).toBe(true);
  fireEvent.click(box);
  expect(screen.queryByTestId("one-tick-error")).toBeNull();
  expect(box).not.toHaveAttribute("aria-invalid");
  expect(box).not.toHaveAttribute("aria-describedby");
  // Unticked again: the line is back (it stays until the box is ticked).
  fireEvent.click(box);
  expect(screen.getByTestId("one-tick-error")).toBeInTheDocument();
  fireEvent.click(box);
  expect(box).toBeChecked();
  fireEvent.submit(form);
  await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
  expect(dispatch.mock.calls[0][0]).toBeInstanceOf(FormData);
  expect((dispatch.mock.calls[0][0] as FormData).get("health")).toBe("on");
}

describe("Create account, one tick", () => {
  it("the notice, one unticked box, Create account always enabled, the 'create' line under it; no summary", () => {
    wrap(<SignUpForm oneTick />);
    expectOneTick("signup-submit", o.oneTickLegalCreate);
    expect(screen.getByTestId("signup-submit")).toHaveTextContent(o.signupSubmit);
    expect(screen.queryByTestId("consent-legal-english")).toBeNull();
    expect(screen.queryByTestId("consent-read-health")).toBeNull();
  });

  it("Create account without the tick: the error under the box, focus on it, nothing sent", async () => {
    wrap(<SignUpForm oneTick />);
    await expectTickChecked("signup-submit");
  });

  it("the server's answer to a missing tick (no JS yet): the same line under the box and focus on it, not the old error", () => {
    state = { status: "error", error: "consentRequired", email: "a@b.co" };
    wrap(<SignUpForm oneTick />);
    expect(screen.getByTestId("one-tick-error")).toHaveTextContent(o.oneTickError);
    expect(screen.queryByTestId("signup-error")).toBeNull();
    expect(screen.getByTestId("consent-health")).toHaveFocus();
    expect(screen.getByLabelText(en.auth.emailLabel)).toHaveValue("a@b.co");
  });

  it("the other errors stay where they were (signup-error), with no tick error", () => {
    state = { status: "error", error: "emailTaken", email: "a@b.co" };
    wrap(<SignUpForm oneTick />);
    expect(screen.getByTestId("signup-error")).toHaveTextContent(o.errEmailTaken);
    expect(screen.queryByTestId("one-tick-error")).toBeNull();
    expect(screen.getByTestId("consent-health")).not.toHaveFocus();
  });

  it("the English-only line and the consumer health data link, where they apply", () => {
    wrap(<SignUpForm oneTick legalInEnglish healthLink />);
    expect(screen.getByTestId("consent-legal-english")).toHaveTextContent(o.consentLegalEnglish);
    expect(screen.getByTestId("consent-read-health")).toHaveAttribute("href", "/consumer-health-data");
  });

  it("while it's sending: Create account is disabled", () => {
    pending = true;
    wrap(<SignUpForm oneTick />);
    expect(screen.getByTestId("signup-submit")).toBeDisabled();
  });

  it("off: the three boxes and the summary, as before", () => {
    wrap(<SignUpForm />);
    for (const id of ["consent-privacy", "consent-health", "consent-age", "signup-summary"]) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.queryByTestId("one-tick-legal")).toBeNull();
    expect(screen.getByTestId("consent-notice")).toHaveTextContent(o.consentNotice);
  });
});

describe("Consent, one tick", () => {
  it("the notice, one unticked box, Continue always enabled, the 'continue' line; never the 18+ box", () => {
    wrap(<ConsentForm askAge showBack={false} oneTick />);
    expectOneTick("consent-continue", o.oneTickLegalContinue);
    expect(screen.getByTestId("consent-continue")).toHaveTextContent(o.consentContinue);
  });

  it("Continue without the tick: the error under the box, focus on it, nothing sent", async () => {
    wrap(<ConsentForm askAge={false} showBack={false} oneTick />);
    await expectTickChecked("consent-continue");
  });

  it("the server's answers: a missing tick under the box with focus; a failure is the generic error, Continue still there", () => {
    state = { status: "error", error: "required" };
    const view = wrap(<ConsentForm askAge={false} showBack={false} oneTick />);
    expect(screen.getByTestId("one-tick-error")).toHaveTextContent(o.oneTickError);
    expect(screen.getByTestId("consent-health")).toHaveFocus();
    expect(screen.queryByTestId("consent-error")).toBeNull();
    view.unmount();
    state = { status: "error", error: "generic" };
    wrap(<ConsentForm askAge={false} showBack={false} oneTick />);
    expect(screen.getByTestId("consent-error")).toHaveTextContent(en.auth.errGeneric);
    expect(screen.queryByTestId("one-tick-error")).toBeNull();
    expect(screen.getByTestId("consent-continue")).toBeEnabled();
  });
});

// The strings, in every language.
const ALL = { en, fr, es, "pt-br": ptBr, de, it: itMessages, th };
const tags = (s: string) => [...s.matchAll(/<(\w+)>(.*?)<\/\1>/g)].map((m) => [m[1], m[2]]);

describe("the one-tick strings", () => {
  it("the notice keeps the operator: each language's operator sentence from consentNotice, word for word (the 14 Nov call; EDPB 05/2020)", () => {
    for (const [locale, m] of Object.entries(ALL)) {
      const { consentNotice, oneTickOperator, oneTickNotice } = m.onboarding;
      expect(consentNotice.startsWith(`${oneTickOperator} `), locale).toBe(true);
      expect(oneTickOperator, locale).toContain("BurrowSoft");
      // The rest is the new text, without a second "by BurrowSoft".
      expect(oneTickNotice, locale).not.toContain("BurrowSoft");
    }
  });

  it("both legal lines link the Terms, then the Privacy Policy, by the names today's box uses", () => {
    for (const [locale, m] of Object.entries(ALL)) {
      const create = tags(m.onboarding.oneTickLegalCreate);
      expect(create.map(([tag]) => tag), locale).toEqual(["terms", "privacy"]);
      expect(tags(m.onboarding.oneTickLegalContinue), locale).toEqual(create);
      for (const [, name] of create) expect(m.onboarding.consentPrivacy, `${locale}: ${name}`).toContain(name.replace(/^l'/, ""));
      expect(m.onboarding.oneTickLegalCreate, locale).toContain("18");
      expect(m.onboarding.oneTickLegalContinue, locale).toContain("18");
    }
  });
});
