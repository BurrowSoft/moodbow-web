"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { gateChanged } from "@/lib/journal/gateChanged";
import { getMe, hasCurrentConsent } from "@/lib/journal/me";
import { dataLocale } from "@/i18n/routing";
import { pageGate } from "@/lib/conditions";
import { consentItem, oneTickItems, withLanguage, type ConsentItem } from "@/lib/legalVersions";
import { grantedAtConsent } from "@/lib/onboardingConsent";
import { isAuthOutage } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ConsentState = { status: "idle" } | { status: "error"; error: "required" | "age" | "generic" };

// Consent (M3). Both required boxes (Terms + Privacy, health data) must be
// ticked; the server checks again, whatever the browser sent.
// - Signed out (new account): the grants go into a short-lived cookie that
//   /sign-up turns into signup metadata (lib/onboardingConsent.ts).
// - Signed in without current consents (an older account, a new policy
//   version): record_consents now, then on to the journal. The 18+ box is
//   asked here too only when that account has no 18+ consent yet.
// - One tick (one-tick-live, 1.4.4 A1): the health box is the only one; Continue itself agrees to the
//   Terms, the Privacy Policy and 18+ (the legal line under it). All four are recorded, at the same
//   versions, each with the screen's wording ("text"), as the app's consent screen does.
export async function giveConsent(_prev: ConsentState, form: FormData): Promise<ConsentState> {
  const oneTick = pageGate("one-tick-live") !== "hidden";
  if (form.get("health") !== "on" || (!oneTick && form.get("privacy") !== "on")) return { status: "error", error: "required" };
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
  let items: ConsentItem[] = oneTickItems();
  if (!oneTick) {
    const me = await getMe(supabase);
    const needsAge = !me || !hasCurrentConsent(me, "age_18");
    if (needsAge && form.get("age") !== "on") return { status: "error", error: "age" };
    items = [...grantedAtConsent(), ...(needsAge ? [consentItem("age_18")] : [])];
  }
  const { error } = await supabase.rpc("record_consents", { p_items: withLanguage(items, dataLocale(locale)) });
  if (error) return { status: "error", error: "generic" };
  gateChanged();
  return redirect({ href: "/app", locale });
}
