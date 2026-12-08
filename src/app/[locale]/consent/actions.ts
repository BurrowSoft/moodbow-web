"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { gateChanged } from "@/lib/journal/gateChanged";
import { dataLocale } from "@/i18n/routing";
import { oneTickItems, withLanguage } from "@/lib/legalVersions";
import { isAuthOutage } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ConsentState = { status: "idle" } | { status: "error"; error: "required" | "generic" };

// Consent (M3), for signed-in accounts without current consents (an older account, a new policy version):
// the one tick (1.4.4 A1, decision 269). The health box is the only one, checked here again whatever the
// browser sent; Continue itself agrees to the Terms, the Privacy Policy and 18+ (the legal line under it).
// All four are recorded with record_consents, at the same versions, each with the screen's wording
// ("text"), as the app's consent screen does; then on to the journal.
export async function giveConsent(_prev: ConsentState, form: FormData): Promise<ConsentState> {
  if (form.get("health") !== "on") return { status: "error", error: "required" };
  const locale = await getLocale();
  const supabase = await createSupabaseServerClient();
  const { data, error: userError } = supabase ? await supabase.auth.getUser() : { data: { user: null }, error: null };
  const user = data.user;
  // Auth didn't answer: this is a signed-in person we can't see right now,
  // not a new account; never start the sign-up path for them.
  if (!user && isAuthOutage(userError)) return { status: "error", error: "generic" };

  // A new account gives its consents on Create account now (1.3 §6), never through here.
  if (!supabase || !user) return redirect({ href: "/sign-up", locale });

  // Never the AI consent, whatever the form sent: it's asked only in Me → AI, on its own sheet,
  // where AI is actually available (UX, 23 Nov, the AI go-live, as the app).
  const { error } = await supabase.rpc("record_consents", { p_items: withLanguage(oneTickItems(), dataLocale(locale)) });
  if (error) return { status: "error", error: "generic" };
  gateChanged();
  return redirect({ href: "/app", locale });
}
