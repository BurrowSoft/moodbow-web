"use client";

import { useActionState, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { AuthField, primaryButtonClass, standaloneLinkClass, textLinkClass } from "@/components/AuthField";
import { FocusOnMount } from "@/components/FocusOnMount";
import { OneTickConsent } from "@/components/OneTickConsent";
import { signUpFlow, type SignUpState } from "./actions";
import { countTap } from "@/lib/analyticsEvents";
import { CONSENT_NOTICE_CLASS } from "@/lib/legalVersions";
import { wholeNames } from "@/lib/wholeNames";
import { LARGE_TEXT_CAP } from "@/lib/ui/largeText";

const ERROR_KEYS = {
  emailInvalid: ["auth", "errEmailInvalid"],
  passwordShort: ["onboarding", "errPasswordShort"],
  // The browser keeps Create account off until the boxes are ticked; this is for the rest (no JS).
  consentRequired: ["onboarding", "errConsentRequired"],
  ageRequired: ["onboarding", "errAgeRequired"],
  emailTaken: ["onboarding", "errEmailTaken"],
  // Too many tries: the same words as Send it again's notice (UX).
  rateLimited: ["auth", "errRateLimited"],
  generic: ["auth", "errGeneric"],
} as const;

// The browser's IANA time zone, for the profile's "today" (never UTC dates).
const subscribe = () => () => {};
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
const noTimeZoneOnServer = () => "";
const hydratedNow = () => true;
const notHydrated = () => false;

// Round 3, batch E (S3): every consent control is a target of at least 24 × 24 px (WCAG 2.5.8),
// the boxes 24 px and the Read links at least 24 px tall, with the look unchanged otherwise.
const LEGAL_LINK = "inline-flex min-h-[24px] items-center";

// One consent box: its own, unticked, required (the action checks again).
function Box({ name, label, checked, onChange, testId, describedBy, invalid }: { name: string; label: string; checked: boolean; onChange: (v: boolean) => void; testId: string; describedBy?: string; invalid?: boolean }) {
  return (
    <label className="flex items-start gap-[12px] rounded-2xl border border-border bg-surface p-[16px] text-text">
      <input
        type="checkbox"
        name={name}
        data-testid={testId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        required
        aria-describedby={describedBy}
        aria-invalid={invalid ? true : undefined}
        className="mt-[2px] h-[24px] w-[24px] shrink-0 accent-[var(--accent)]"
      />
      <span className="min-w-0">{wholeNames(label)}</span>
    </label>
  );
}

// Create account → Check email, on one page. The password typed here stays
// in this component's memory only, so "I've confirmed my email" can sign in
// without asking again (decision: web-only button). Nothing is stored.
// The consents are here too (1.3 §6; the Reviewer's rulings): what Moodbow is, in the welcome's
// three lines, above the boxes; Terms and Privacy, health data, and 18+, each its own unticked box
// with its link (opened in a new tab, so what's typed stays). No AI box: AI consent is asked only in
// Me → AI, where AI is actually available (UX, 23 Nov, the AI go-live, as the app).
// Create account stays off until the required boxes are ticked, once the page runs.
// oneTick (one-tick-live, 1.4.4 A1): instead of the summary and the three boxes, the one-tick consent
// (OneTickConsent, "create"): one health box, Create account always enabled, and the legal line under it.
// The old boxes stay until a cleanup PR after the flip.
export function SignUpForm({ healthLink = false, legalInEnglish = false, oneTick = false }: { healthLink?: boolean; legalInEnglish?: boolean; oneTick?: boolean }) {
  const t = useTranslations("onboarding");
  const ta = useTranslations("auth");
  const tc = useTranslations("common");
  const [privacy, setPrivacy] = useState(false);
  const [health, setHealth] = useState(false);
  const [age, setAge] = useState(false);
  // One tick: Create account used without it (the error line until it's ticked), and the box for focus.
  const [tapMissing, setTapMissing] = useState(false);
  const healthBox = useRef<HTMLInputElement>(null);
  const hydrated = useSyncExternalStore(subscribe, hydratedNow, notHydrated);
  const [state, action, pending] = useActionState<SignUpState, FormData>(signUpFlow, { status: "idle" });
  const [password, setPassword] = useState("");
  // Typed before the page's code ran: taken into state here, or the next render
  // would empty the field. It stays in this component, as ever.
  const passwordField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const typed = passwordField.current?.value;
    if (typed) setPassword(typed);
  }, []);
  const timeZone = useSyncExternalStore(subscribe, browserTimeZone, noTimeZoneOnServer);
  // "Sent again" twice in a row is the same text: empty the region on each
  // resend, so the next answer is announced again (reviewer #39). A new
  // answer (a new state object) shows it again.
  const [resending, setResending] = useState(false);
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    setResending(false);
  }
  // Counted once, when the form was accepted (specs/analytics.md): a resend keeps this true.
  const accepted = state.status === "checkEmail";
  useEffect(() => {
    if (accepted) countTap("signup_submitted");
  }, [accepted]);
  // The server's answer to a missing tick (sent before the page's code ran): focus on the box, as a tap does.
  useEffect(() => {
    if (oneTick && state.status === "error" && state.error === "consentRequired") healthBox.current?.focus();
  }, [oneTick, state]);

  if (state.status === "checkEmail") {
    const NOTICES = {
      resent: "checkEmailResent",
      notConfirmed: "errEmailNotConfirmed",
      rateLimited: "errRateLimited",
      generic: "errGeneric",
    } as const;
    const notice = state.notice ? ta(NOTICES[state.notice]) : null;
    return (
      <div className="space-y-6" data-testid="check-email">
        <FocusOnMount className="text-2xl font-medium text-text">{wholeNames(t("checkEmailTitle"))}</FocusOnMount>
        <p>{wholeNames(t("checkEmailBody", { email: state.email }))}</p>
        {/* "Sent again" goes in a region that's always there (so it's
            announced); a problem is an alert. */}
        <p role="status" className="font-medium text-text empty:hidden" data-testid={state.notice === "resent" ? "check-email-notice" : undefined}>
          {state.notice === "resent" && !resending ? notice : null}
        </p>
        {notice && state.notice !== "resent" && (
          <p role="alert" data-testid="check-email-notice" className="font-medium text-text">
            {notice}
          </p>
        )}
        <form action={action}>
          <input type="hidden" name="intent" value="confirmed" />
          <input type="hidden" name="password" value={password} />
          <button type="submit" disabled={pending} data-testid="check-email-confirmed" className={primaryButtonClass}>
            {wholeNames(t("checkEmailConfirmed"))}
          </button>
        </form>
        <form action={action} onSubmit={() => setResending(true)}>
          <input type="hidden" name="intent" value="resend" />
          <button type="submit" disabled={pending} data-testid="check-email-resend" data-count="signup_resend" className={textLinkClass}>
            {wholeNames(t("checkEmailResend"))}
          </button>
        </form>
      </div>
    );
  }

  const error = state.status === "error" ? state.error : null;
  // With one tick, a missing tick is said under its box (OneTickConsent), not here.
  const missing = oneTick && !health && (tapMissing || error === "consentRequired");
  const message = error && !(oneTick && error === "consentRequired") ? (ERROR_KEYS[error][0] === "auth" ? ta(ERROR_KEYS[error][1]) : t(ERROR_KEYS[error][1])) : null;
  // The error is tied to the field it's about (aria-invalid + described by).
  const errorOn = error === "passwordShort" ? "password" : error === "ageRequired" ? "age" : error === "consentRequired" ? "consent" : error === "emailInvalid" || error === "emailTaken" ? "email" : null;
  const smallText = "leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))]";
  // One tick: Create account without the tick shows the error under the box, focuses it and sends nothing.
  const checkTick = (e: FormEvent<HTMLFormElement>) => {
    if (health) return;
    e.preventDefault();
    setTapMissing(true);
    healthBox.current?.focus();
  };
  const submitRow = (
    <>
      {message && (
        <p id="signup-error" role="alert" data-testid="signup-error" className="font-medium text-accent">
          {message}
        </p>
      )}
      <button type="submit" disabled={pending || (!oneTick && hydrated && !(privacy && health && age))} data-testid="signup-submit" className={primaryButtonClass}>
        {wholeNames(t("signupSubmit"))}
      </button>
    </>
  );
  return (
    <div className="space-y-6">
      {/* Decision 231's cap, as the form under it (UX, 20 Nov: "montren / t" at fr 320 px / 300 %).
          With one tick it goes: the notice carries the privacy promise. */}
      {!oneTick && (
        <ul data-testid="signup-summary" data-hyphenate className={`list-disc space-y-1 ps-5 text-muted ${LARGE_TEXT_CAP}`}>
          <li>{wholeNames(t("welcome1Body"))}</li>
          <li>{wholeNames(t("welcome2Body"))}</li>
          <li>{wholeNames(t("welcome3BodyNoAi"))}</li>
        </ul>
      )}
      <form action={action} onSubmit={oneTick ? checkTick : undefined} noValidate data-hyphenate className="space-y-5 max-sm:[font-size:min(1rem,max(10vw,32px))]">
        <input type="hidden" name="intent" value="signup" />
        <input type="hidden" name="time_zone" value={timeZone} />
        <AuthField
          id="email"
          label={ta("emailLabel")}
          type="email"
          autoComplete="email"
          defaultValue={state.status === "error" ? state.email : undefined}
          errorId={errorOn === "email" ? "signup-error" : undefined}
        />
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-text">
            {wholeNames(ta("passwordLabel"))}
          </label>
          <input
            ref={passwordField}
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={errorOn === "password" ? "password-hint signup-error" : "password-hint"}
            aria-invalid={errorOn === "password" ? true : undefined}
            className="mt-2 block w-full rounded-2xl border border-border bg-surface px-4 py-3 text-base text-text outline-none focus-visible:border-accent"
          />
          <p id="password-hint" className="mt-1 text-sm">
            {wholeNames(t("passwordHint"))}
          </p>
        </div>
        {oneTick ? (
          <OneTickConsent variant="create" checked={health} onChange={setHealth} boxRef={healthBox} missing={missing} legalInEnglish={legalInEnglish} healthLink={healthLink}>
            {submitRow}
          </OneTickConsent>
        ) : (
          <>
            {/* Who keeps what, right above the boxes, never collapsed (decisions 224, 226; as on Consent). */}
            <p data-testid="consent-notice" className={CONSENT_NOTICE_CLASS}>
              {wholeNames(t("consentNotice"))}
            </p>
            <Box name="privacy" testId="consent-privacy" label={t("consentPrivacy")} checked={privacy} onChange={setPrivacy} describedBy={errorOn === "consent" ? "signup-error" : undefined} invalid={errorOn === "consent" && !privacy} />
            <p className={`flex flex-wrap gap-x-[24px] gap-y-[4px] px-[4px] ${smallText}`}>
              <Link href="/terms" target="_blank" rel="noopener" data-testid="consent-read-terms" className={`${textLinkClass} ${LEGAL_LINK}`}>
                {wholeNames(t("consentReadTerms"))} <span className="sr-only">{wholeNames(tc("opensInNewTab"))}</span>
              </Link>
              <Link href="/privacy" target="_blank" rel="noopener" data-testid="consent-read-privacy" className={`${textLinkClass} ${LEGAL_LINK}`}>
                {wholeNames(t("consentReadPrivacy"))} <span className="sr-only">{wholeNames(tc("opensInNewTab"))}</span>
              </Link>
            </p>
            {/* Said only where the Terms and Privacy Policy really are in English here (as on Consent). */}
            {legalInEnglish && (
              <p data-testid="consent-legal-english" className={`px-[4px] text-muted ${smallText}`}>
                {wholeNames(t("consentLegalEnglish"))}
              </p>
            )}
            <Box name="health" testId="consent-health" label={t("consentHealth")} checked={health} onChange={setHealth} describedBy={errorOn === "consent" ? "signup-error" : undefined} invalid={errorOn === "consent" && !health} />
            {healthLink && (
              <p className={`px-[4px] ${smallText}`}>
                <Link href="/consumer-health-data" target="_blank" rel="noopener" data-testid="consent-read-health" className={`${textLinkClass} ${LEGAL_LINK}`}>
                  {wholeNames(tc("consumerHealthData"))} <span className="sr-only">{wholeNames(tc("opensInNewTab"))}</span>
                </Link>
              </p>
            )}
            <Box name="age" testId="consent-age" label={t("ageConfirm")} checked={age} onChange={setAge} describedBy={errorOn === "age" ? "signup-error" : undefined} invalid={errorOn === "age"} />
            {submitRow}
          </>
        )}
      </form>
      <p>
        <Link href="/sign-in" data-testid="signup-to-signin" className={standaloneLinkClass}>
          {wholeNames(t("signupHaveAccount"))}
        </Link>
      </p>
    </div>
  );
}
