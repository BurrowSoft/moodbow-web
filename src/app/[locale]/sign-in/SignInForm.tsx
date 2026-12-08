"use client";

import { useActionState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { AuthField, primaryButtonClass, textLinkClass } from "@/components/AuthField";
import { signIn, type SignInState } from "./actions";

const ERROR_KEYS = {
  emailMissing: "errEmailMissing",
  emailInvalid: "errEmailInvalid",
  passwordMissing: "errPasswordMissing",
  badCredentials: "errBadCredentials",
  rateLimited: "errRateLimited",
  generic: "errGeneric",
} as const;

export function SignInForm() {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, { status: "idle" });

  const message =
    state.status === "error" ? t(ERROR_KEYS[state.error]) : state.status === "notConfirmed" ? t("errEmailNotConfirmed") : null;
  const lastEmail = state.status === "idle" ? undefined : state.email;
  // The message is tied to the field it's about: an empty password to the password field, the rest to email.
  const onPassword = state.status === "error" && state.error === "passwordMissing";
  // On any error, focus goes to that field (1.4.4 A3, the Web Tester's W9): after a click on Sign in it
  // would otherwise drop to the page, and the field is where the message is read from. Once per answer.
  useEffect(() => {
    if (state.status !== "error") return;
    document.getElementById(state.error === "passwordMissing" ? "password" : "email")?.focus();
  }, [state]);

  return (
    <div className="space-y-6">
      <form action={action} noValidate className="space-y-5">
        <input type="hidden" name="intent" value="signin" />
        <AuthField
          id="email"
          label={t("emailLabel")}
          type="email"
          autoComplete="email"
          defaultValue={lastEmail}
          errorId={message && !onPassword ? "signin-error" : undefined}
        />
        <AuthField id="password" label={t("passwordLabel")} type="password" autoComplete="current-password" errorId={onPassword ? "signin-error" : undefined} />
        {message && (
          <p id="signin-error" role="alert" data-testid="signin-error" className="font-medium text-accent">
            {message}
          </p>
        )}
        {/* Always there, so "sent again" is announced when it appears. */}
        <p role="status" data-testid={state.status === "resent" ? "signin-resent" : undefined} className="font-medium text-text empty:hidden">
          {state.status === "resent" ? t("checkEmailResent") : null}
        </p>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {t("signinSubmit")}
        </button>
      </form>
      {(state.status === "notConfirmed" || state.status === "resent") && (
        <form action={action}>
          <input type="hidden" name="intent" value="resend" />
          <button type="submit" disabled={pending} className={textLinkClass}>
            {t("checkEmailResend")}
          </button>
        </form>
      )}
      <p className="flex flex-col gap-3">
        <Link href="/forgot-password" className={textLinkClass}>
          {t("signinForgot")}
        </Link>
        <Link href="/sign-up" data-testid="signin-to-signup" data-count="signin_to_signup" className={textLinkClass}>
          {t("signinNoAccount")}
        </Link>
      </p>
    </div>
  );
}
