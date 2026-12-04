"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { isRateLimit, logAuthFailure } from "@/lib/authErrors";
import { isValidEmail, normalizeEmail } from "@/lib/email";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SignInState =
  | { status: "idle" }
  | { status: "error"; error: "emailMissing" | "emailInvalid" | "passwordMissing" | "badCredentials" | "rateLimited" | "generic"; email?: string }
  // The email is kept so "Send it again" can resend the confirmation link.
  | { status: "notConfirmed"; email: string }
  | { status: "resent"; email: string };

// Email + password sign-in (and, with intent=resend, "Send it again").
// Supabase error codes map to copy, never its messages. The password is
// never logged or returned.
export async function signIn(prev: SignInState, form: FormData): Promise<SignInState> {
  if (form.get("intent") === "resend") return resendConfirmation(prev);
  const email = normalizeEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  const typed = String(form.get("email") ?? "");
  // Empty fields are named before anything is sent (1.4.4 A3, as the app): an empty or spaces-only
  // email is "Enter your email", an empty password "Enter your password", never a wrong-password line.
  if (!email) return { status: "error", error: "emailMissing", email: typed };
  if (!isValidEmail(email)) return { status: "error", error: "emailInvalid", email: typed };
  if (!password) return { status: "error", error: "passwordMissing", email: typed };

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    logAuthFailure("sign-in", { name: "no_config" });
    return { status: "error", error: "generic", email: typed };
  }
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "invalid_credentials") return { status: "error", error: "badCredentials", email: typed };
    if (error.code === "email_not_confirmed") return { status: "notConfirmed", email };
    logAuthFailure("sign-in", error);
    return { status: "error", error: "generic", email: typed };
  }
  redirect({ href: "/app", locale: await getLocale() });
  return { status: "idle" };
}

// "Send it again" after email_not_confirmed. No redirect URL: the send-email
// hook builds the link itself.
async function resendConfirmation(prev: SignInState): Promise<SignInState> {
  if (prev.status !== "notConfirmed" && prev.status !== "resent") return prev;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", error: "generic", email: prev.email };
  const { error } = await supabase.auth.resend({ type: "signup", email: prev.email });
  // Naming the rate limit reveals nothing new: Supabase's public /resend
  // endpoint gives anyone the same 429 signal for any address.
  if (error) return { status: "error", error: isRateLimit(error) ? "rateLimited" : "generic", email: prev.email };
  return { status: "resent", email: prev.email };
}
