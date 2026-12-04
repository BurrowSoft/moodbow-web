"use server";

import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { dataLocale } from "@/i18n/routing";
import { isRateLimit, logAuthFailure } from "@/lib/authErrors";
import { isValidEmail, normalizeEmail } from "@/lib/email";
import { pageGate } from "@/lib/conditions";
import { consentItem, oneTickItems, withLanguage } from "@/lib/legalVersions";
import { CONSENT_COOKIE, grantedAtConsent } from "@/lib/onboardingConsent";
import { PASSWORD_MIN_LENGTH } from "@/lib/password";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SignUpState =
  | { status: "idle" }
  // email/age echo what was typed: React resets the form after an action,
  // and the fields come back from these values (the password is held by the
  // page and never echoed).
  | { status: "error"; error: "emailInvalid" | "passwordShort" | "consentRequired" | "ageRequired" | "emailTaken" | "rateLimited" | "generic"; email?: string; age?: boolean }
  // notice: the outcome of the last action on the Check email step.
  | { status: "checkEmail"; email: string; notice?: "resent" | "notConfirmed" | "rateLimited" | "generic" };

// The IANA zone the browser reports; the DB validates it and falls back to
// UTC when it's not one Postgres knows.
const TIME_ZONE = /^[A-Za-z0-9_+\-/]{1,64}$/;

// One action for the Create account screen and its Check email step:
// intent=signup creates the account; intent=confirmed ("I've confirmed my
// email") signs in with the credentials still held in the page's memory;
// intent=resend sends the confirmation again. Passwords are never logged,
// stored or returned.
export async function signUpFlow(prev: SignUpState, form: FormData): Promise<SignUpState> {
  const intent = form.get("intent");
  if (intent === "resend") return resend(prev);
  if (intent === "confirmed") return confirmedSignIn(prev, form);
  return signUp(form);
}

async function signUp(form: FormData): Promise<SignUpState> {
  const locale = await getLocale();
  type SignUpError = Extract<SignUpState, { status: "error" }>["error"];
  const fail = (error: SignUpError): SignUpState => ({ status: "error", error, email: String(form.get("email") ?? ""), age: form.get("age") === "on" });
  const email = normalizeEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  if (!isValidEmail(email)) return fail("emailInvalid");
  if ([...password].length < PASSWORD_MIN_LENGTH) return fail("passwordShort");
  // One tick (one-tick-live, 1.4.4 A1): the health box is the only one, checked here again whatever the
  // browser sent. Create account itself agrees to the Terms, the Privacy Policy and 18+ (the legal line
  // under it), so all four are recorded, at the same versions, each with the screen's wording ("text").
  const oneTick = pageGate("one-tick-live") !== "hidden";
  if (oneTick && form.get("health") !== "on") return fail("consentRequired");
  // The consents, on this form (1.3 §6): each its own box, never pre-ticked, checked here again
  // whatever the browser sent. Per item with POLICY_VERSIONS, as Consent records them.
  if (!oneTick && (form.get("privacy") !== "on" || form.get("health") !== "on")) return fail("consentRequired");
  if (!oneTick && form.get("age") !== "on") return fail("ageRequired");
  // Never the AI consent, whatever the form sent: it's asked only in Me → AI, on its own sheet,
  // where AI is actually available (UX, 23 Nov, the AI go-live, as the app).
  const consents = oneTick ? oneTickItems() : [...grantedAtConsent(), consentItem("age_18")];
  const store = await cookies();

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    logAuthFailure("sign-up", { name: "no_config" });
    return fail("generic");
  }
  const tz = String(form.get("time_zone") ?? "");
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    // Read by the auth trigger (moodbow-app migration 001): profile + consents.
    // No country: the web doesn't know it (the registry default applies).
    options: { data: { locale: dataLocale(locale), time_zone: TIME_ZONE.test(tz) ? tz : null, consents: withLanguage(consents, dataLocale(locale)) } },
  });
  if (error) {
    if (error.code === "user_already_exists" || error.code === "email_exists") return fail("emailTaken");
    if (error.code === "weak_password") return fail("passwordShort");
    if (error.code === "email_address_invalid") return fail("emailInvalid");
    // Too many tries (429 / over_*): said plainly, as Send it again does (UX).
    // Logged too, its kind only: which limit it was.
    if (isRateLimit(error)) {
      logAuthFailure("sign-up", error);
      return fail("rateLimited");
    }
    logAuthFailure("sign-up", error);
    return fail("generic");
  }
  // With email confirmation on, Supabase answers an existing address with a
  // user that has no identities (and sends nothing).
  if (data.user && data.user.identities?.length === 0) return fail("emailTaken");
  // No confirmation required on this project → already signed in.
  // Straight into the journal: Setup comes after first use (1.3 §6). An old consent cookie from
  // the previous flow is cleared on the way.
  if (data.session) {
    store.delete(CONSENT_COOKIE);
    return redirect({ href: "/app", locale });
  }
  return { status: "checkEmail", email };
}

async function confirmedSignIn(prev: SignUpState, form: FormData): Promise<SignUpState> {
  if (prev.status !== "checkEmail") return prev;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ...prev, notice: "generic" };
  const password = String(form.get("password") ?? "");
  const { error } = await supabase.auth.signInWithPassword({ email: prev.email, password });
  if (error) return { ...prev, notice: error.code === "email_not_confirmed" ? "notConfirmed" : "generic" };
  // Signed in and leaving /sign-up: the consents are in the account now.
  (await cookies()).delete(CONSENT_COOKIE);
  return redirect({ href: "/app", locale: await getLocale() });
}

async function resend(prev: SignUpState): Promise<SignUpState> {
  if (prev.status !== "checkEmail") return prev;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ...prev, notice: "generic" };
  const { error } = await supabase.auth.resend({ type: "signup", email: prev.email });
  // UX: the user's own just-created account, so a rate limit is named.
  return { ...prev, notice: !error ? "resent" : isRateLimit(error) ? "rateLimited" : "generic" };
}
