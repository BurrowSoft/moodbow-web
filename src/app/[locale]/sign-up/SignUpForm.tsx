"use client";

import { useActionState, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { AuthField, primaryButtonClass, standaloneLinkClass, textLinkClass } from "@/components/AuthField";
import { FocusOnMount } from "@/components/FocusOnMount";
import { OneTickConsent } from "@/components/OneTickConsent";
import { signUpFlow, type SignUpState } from "./actions";
import { countTap } from "@/lib/analyticsEvents";
import { wholeNames } from "@/lib/wholeNames";

// consentRequired has no line here: a missing tick is said under its box (OneTickConsent).
const ERROR_KEYS = {
  emailInvalid: ["auth", "errEmailInvalid"],
  passwordShort: ["onboarding", "errPasswordShort"],
  emailTaken: ["onboarding", "errEmailTaken"],
  // Too many tries: the same words as Send it again's notice (UX).
  rateLimited: ["auth", "errRateLimited"],
  generic: ["auth", "errGeneric"],
} as const;

// The browser's IANA time zone, for the profile's "today" (never UTC dates).
const subscribe = () => () => {};
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
const noTimeZoneOnServer = () => "";

// Create account → Check email, on one page. The password typed here stays
// in this component's memory only, so "I've confirmed my email" can sign in
// without asking again (decision: web-only button). Nothing is stored.
// The consent is here too (1.4.4 A1, decision 269): the one-tick consent (OneTickConsent, "create"), with one
// health box, Create account always enabled, and the legal line under it for the Terms, the Privacy Policy
// and 18+. No AI box: AI consent is asked only in Me → AI, where AI is actually available (UX, 23 Nov, the
// AI go-live, as the app).
export function SignUpForm({ healthLink = false, legalInEnglish = false }: { healthLink?: boolean; legalInEnglish?: boolean }) {
  const t = useTranslations("onboarding");
  const ta = useTranslations("auth");
  const [health, setHealth] = useState(false);
  // Create account used without the tick (the error line until it's ticked), and the box for focus.
  const [tapMissing, setTapMissing] = useState(false);
  const healthBox = useRef<HTMLInputElement>(null);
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
    if (state.status === "error" && state.error === "consentRequired") healthBox.current?.focus();
  }, [state]);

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
  // A missing tick is said under its box (OneTickConsent), not here.
  const missing = !health && (tapMissing || error === "consentRequired");
  const message = error && error !== "consentRequired" ? (ERROR_KEYS[error][0] === "auth" ? ta(ERROR_KEYS[error][1]) : t(ERROR_KEYS[error][1])) : null;
  // The error is tied to the field it's about (aria-invalid + described by).
  const errorOn = error === "passwordShort" ? "password" : error === "emailInvalid" || error === "emailTaken" ? "email" : null;
  // Create account without the tick shows the error under the box, focuses it and sends nothing.
  const checkTick = (e: FormEvent<HTMLFormElement>) => {
    if (health) return;
    e.preventDefault();
    setTapMissing(true);
    healthBox.current?.focus();
  };
  return (
    <div className="space-y-6">
      <form action={action} onSubmit={checkTick} noValidate data-hyphenate className="space-y-5 max-sm:[font-size:min(1rem,max(10vw,32px))]">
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
        <OneTickConsent variant="create" checked={health} onChange={setHealth} boxRef={healthBox} missing={missing} legalInEnglish={legalInEnglish} healthLink={healthLink}>
          {message && (
            <p id="signup-error" role="alert" data-testid="signup-error" className="font-medium text-accent">
              {message}
            </p>
          )}
          <button type="submit" disabled={pending} data-testid="signup-submit" className={primaryButtonClass}>
            {wholeNames(t("signupSubmit"))}
          </button>
        </OneTickConsent>
      </form>
      <p>
        <Link href="/sign-in" data-testid="signup-to-signin" className={standaloneLinkClass}>
          {wholeNames(t("signupHaveAccount"))}
        </Link>
      </p>
    </div>
  );
}
