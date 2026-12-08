"use client";

import type { ReactNode, RefObject } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { textLinkClass } from "@/components/AuthField";
import { CONSENT_NOTICE_CLASS } from "@/lib/legalVersions";
import { wholeNames } from "@/lib/wholeNames";

export const ONE_TICK_ERROR_ID = "one-tick-error";

// The legal line and the English-only line: small, as the old Read links were.
const SMALL_TEXT = "px-[4px] leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))]";

type Props = {
  // "create" on Create account, "continue" on Consent (a signed-in account asked again).
  variant: "create" | "continue";
  checked: boolean;
  onChange: (checked: boolean) => void;
  // The box takes focus when the button is used without the tick.
  boxRef: RefObject<HTMLInputElement | null>;
  // The error line under the box: the button was used without the tick (or the server said so).
  missing: boolean;
  legalInEnglish: boolean;
  healthLink?: boolean;
  // The form's own lines and its button, between the box and the legal line.
  children: ReactNode;
};

// The one-tick consent (1.4.4 A1, decision 269), shared by Create account and Consent:
// - the notice: who runs Moodbow (each language's operator sentence, oneTickOperator: the controller's identity
//   at the point of consent, EDPB 05/2020; pinned byte for byte in one-tick.test), then what's kept and why;
// - ONE unticked box, the health-data consent (GDPR art. 9 explicit consent);
// - the button (the form's, always enabled): without the tick it shows the error line under the box, moves
//   focus to the box and sends nothing. The server checks the tick again;
// - one line under the button for the Terms, the Privacy Policy and 18+, with both names as links.
// The button records privacy, terms and 18+, the tick health data, at the unchanged versions (oneTickItems).
export function OneTickConsent({ variant, checked, onChange, boxRef, missing, legalInEnglish, healthLink = false, children }: Props) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  // A link inside the sentence (WCAG 2.5.8's inline exception), opened in a new tab so what's typed stays.
  const legalLink = (href: "/terms" | "/privacy", testId: string) =>
    function LegalLink(chunks: ReactNode) {
      return (
        <Link href={href} target="_blank" rel="noopener" data-testid={testId} className={textLinkClass}>
          {chunks}
          <span className="sr-only"> {tc("opensInNewTab")}</span>
        </Link>
      );
    };
  return (
    <>
      {/* Above the box and never collapsed, so nobody consents with it off screen (decisions 224, 226).
          No data-hyphenate of its own here or on the line: both forms carry it (the large-text checks' scope). */}
      <p data-testid="consent-notice" className={CONSENT_NOTICE_CLASS}>
        {wholeNames(`${t("oneTickOperator")} ${t("oneTickNotice")}`)}
      </p>
      <label className="flex items-start gap-[12px] rounded-2xl border border-border bg-surface p-[16px] text-text">
        <input
          ref={boxRef}
          type="checkbox"
          name="health"
          data-testid="consent-health"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          required
          aria-invalid={missing ? true : undefined}
          aria-describedby={missing ? ONE_TICK_ERROR_ID : undefined}
          className="mt-[2px] h-[24px] w-[24px] shrink-0 accent-[var(--accent)]"
        />
        <span className="min-w-0">{wholeNames(t("oneTickHealth"))}</span>
      </label>
      {missing && (
        <p id={ONE_TICK_ERROR_ID} role="alert" data-testid="one-tick-error" className="font-medium text-accent">
          {wholeNames(t("oneTickError"))}
        </p>
      )}
      {healthLink && (
        <p className={SMALL_TEXT}>
          <Link href="/consumer-health-data" target="_blank" rel="noopener" data-testid="consent-read-health" className={`${textLinkClass} inline-flex min-h-[24px] items-center`}>
            {wholeNames(tc("consumerHealthData"))} <span className="sr-only">{wholeNames(tc("opensInNewTab"))}</span>
          </Link>
        </p>
      )}
      {children}
      <p data-testid="one-tick-legal" className={SMALL_TEXT}>
        {t.rich(variant === "create" ? "oneTickLegalCreate" : "oneTickLegalContinue", {
          terms: legalLink("/terms", "consent-read-terms"),
          privacy: legalLink("/privacy", "consent-read-privacy"),
        })}
      </p>
      {/* Said only where the Terms and Privacy Policy really are in English here. */}
      {legalInEnglish && (
        <p data-testid="consent-legal-english" className={`text-muted ${SMALL_TEXT}`}>
          {wholeNames(t("consentLegalEnglish"))}
        </p>
      )}
    </>
  );
}
