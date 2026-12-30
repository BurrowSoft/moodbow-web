import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { JournalUnavailable } from "@/components/JournalUnavailable";
import { SessionEnded } from "@/components/SessionEnded";
import { conditionMet, pageGate } from "@/lib/conditions";
import { aiShown } from "@/lib/journal/ai";
import { currentUser } from "@/lib/journal/currentUser";
import { getMe } from "@/lib/journal/me";
import { readAiPlan } from "@/lib/journal/aiPlan";
import { readPlusPage } from "@/lib/plus/page";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { titledMetadata } from "../../pageMeta";
import { PlusScreen } from "./PlusScreen";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/me/plus">): Promise<Metadata> {
  const { locale } = await params;
  return titledMetadata((await getTranslations({ locale, namespace: "plus" }))("label"), locale);
}

// Me → Moodbow Plus (decision 246, flag "plus"): what's free, what Plus adds,
// and the one button. Reached from the Me banner, a lock's sheet, or the Your
// week line; the trial starts only from here, by the person's own choice.
export default async function PlusPage({ params, searchParams }: PageProps<"/[locale]/app/me/plus">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  if (pageGate("plus") === "hidden") notFound();
  const supabase = await createSupabaseServerClient();
  const { user, ended } = await currentUser(supabase);
  if (ended) return <SessionEnded />;
  if (!supabase || !user) return <JournalUnavailable />;
  const me = await getMe(supabase);
  const plus = me ? await readPlusPage(supabase, user.id, me.profile?.country, locale) : null;
  // A row that can't be read: never an offer to someone who may already pay.
  if (!me || !plus) return <JournalUnavailable />;
  const started = (await searchParams).started === "1";
  // The AI plans' rows (spec §5): while the plans are on (get_my_ai_plan) and AI is available here.
  const aiPlans = aiShown(me) && (await readAiPlan(supabase)).enabled;
  // The free help row names the safety plan only once the web has it (UX, 26 Nov): a claim, so the condition
  // itself (as the Help article reads it), never a Preview's draft.
  // Your week's row (decision 265), only while AI is available here, as the app's: the weekly report's
  // condition met (a claim, so never a Preview's draft, as safetyPlan) and the server's AI answer for this
  // account (aiShown, decision 257), the two that put the report under Insights' AI tab.
  // The 2.0 pet rows (UX, 14 Dec): once 2.0 is in both stores and AI is on (conditions, never a Preview's draft).
  return (
    <section className="space-y-2">
      <PlusScreen view={plus.view} price={plus.price} offer={plus.offer} started={started} safetyPlan={conditionMet("safety-plan-live")} yourWeek={conditionMet("weekly-report-live") && aiShown(me)} aiPlans={aiPlans} pets={conditionMet("app-bo-two") && conditionMet("ai-live")} morePets={conditionMet("app-two-two")} petRoom={conditionMet("app-pet-room")} paws={conditionMet("paws-live")} pawExtras={conditionMet("app-paw-extras")} />
    </section>
  );
}
