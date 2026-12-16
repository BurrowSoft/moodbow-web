import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { JournalUnavailable } from "@/components/JournalUnavailable";
import { SessionEnded } from "@/components/SessionEnded";
import { currentUser } from "@/lib/journal/currentUser";
import { conditionMet, pageGate } from "@/lib/conditions";
import { aiShown, canReflect, FOCUS_AREAS, isTone } from "@/lib/journal/ai";
import { PLAN_OFF, readAiPlan } from "@/lib/journal/aiPlan";
import { getMe, hasCurrentConsent } from "@/lib/journal/me";
import { SUPPORT_EMAIL } from "@/lib/site";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { tabMetadata } from "../pageMeta";
import { SignOutButton } from "./SignOutButton";
import { GetHelpNow } from "@/components/SafetyCard";
import { boSpeaks } from "@/lib/journal/bo";
import { BoMeRow } from "../bo/BoMeRow";
import { AiSettings } from "./AiSettings";
import { Appearance } from "./Appearance";
import { LanguageRegion } from "./LanguageRegion";
import { countryOptions, timeZoneOptions } from "@/lib/region/countries";
import { offeredLocales, routeLocale } from "@/i18n/routing";
import { Reminder } from "./Reminder";
import { YourData } from "./YourData";
import { ImportData } from "./ImportData";
import { headers } from "next/headers";
import { dateLocale } from "@/lib/journal/today";
import { readPlusPage } from "@/lib/plus/page";
import { withTimeout } from "@/lib/ui/withTimeout";
import { extraReminders } from "@/lib/plus/view";
import { PlusInMe } from "./PlusInMe";
import { activeShareLine } from "@/lib/share/shareLinks";
import { MePicture } from "./MePicture";
import { lettersGate } from "@/lib/plus/letters";
import { LockedItem, PlusLock } from "../PlusSheet";
import { standaloneLinkClass } from "@/components/AuthField";

// The export (export_my_data may take 30 s: lib/supabase/deadline) and the
// import batches run in this page's functions: 60, so their own clean error
// comes back before the platform stops the function (reviewer, #122).
export const maxDuration = 60;
// Plus's reads on Me, as a whole (entitlements, then Stripe's own deadline): past this, Me shows
// nothing about Plus (audit batch D). Not exported: a page file exports only Next's own fields.
const PLUS_ON_ME_MS = 10_000;

export async function generateMetadata({ params }: PageProps<"/[locale]/app/me">): Promise<Metadata> {
  return tabMetadata("tabMe", (await params).locale);
}

// "21:00:00" (the database) → "21:00" (the time field).
const hhmm = (time: string | null | undefined) => (time && /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5) : "21:00");

// Me (M7), in the spec's order. Here: AI (M9, only when AI is shown) ·
// Reminder · Language & region · Appearance · Your data · Help · Sign out. No
// version: there's only one web version at a time; the app keeps its own (UX &
// PM 2026-11-06). Get help now (top) comes with the safety card (M8); App lock
// is app-only; Appearance is per device (decision 133).
export default async function MePage({ params }: PageProps<"/[locale]/app/me">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const supabase = await createSupabaseServerClient();
  const { user, ended } = await currentUser(supabase);
  if (ended) return <SessionEnded />;
  if (!supabase || !user) return <JournalUnavailable />;
  const me = await getMe(supabase);
  if (!me) return <JournalUnavailable />;
  const t = await getTranslations("app");
  const tm = await getTranslations("me");
  const tc = await getTranslations("common");
  // Me's links each stand on their own line: at least 24 px tall (standaloneLinkClass).
  const link = standaloneLinkClass;
  // Me's reads in one round (audit batch D, UX 14 Nov): one after another they could pass
  // maxDuration and take the help row, export and delete with them. Plus is capped as on Today:
  // past it, nothing about Plus (null), never an offer to someone who may pay.
  // Your past reports (ruling 10): without Plus, the weekly AI reports already made stay readable
  // here, read-only; with Plus they're on Insights. Only when there's at least one. Counted in the
  // same round, used only once Plus says who this is.
  // Letters to future you are Plus (1.3 §3). Without Plus, the row carries the lock: with no letters
  // yet a tap opens the Plus sheet; with letters it still opens them (they always open, Plus or not).
  // Their count joins the same round too (audit D, the PLAN's #312 day-of rule).
  const plusOn = pageGate("plus") !== "hidden";
  const lettersOn = lettersGate() !== "hidden";
  // Share your week (1.4 G): the number of active links, in the same round, for the always-visible
  // line (UX, the coercion defence). A failed read shows the row without the line.
  const shareOn = pageGate("trusted-share-live") !== "hidden";
  // AI plans (ai-plan.json): Me → AI's counts, in the same round, only where AI is shown. Off or unreadable: today's section.
  const [plusPage, reports, letterCount, activeShares, aiPlan] = await Promise.all([
    plusOn ? withTimeout(readPlusPage(supabase, user.id, me.profile?.country, locale), PLUS_ON_ME_MS).catch(() => null) : null,
    plusOn ? supabase.from("ai_reports").select("id", { count: "exact", head: true }).eq("kind", "weekly") : null,
    lettersOn && plusOn ? supabase.from("letters").select("id", { count: "exact", head: true }) : null,
    shareOn ? supabase.from("share_links").select("id", { count: "exact", head: true }).is("revoked_at", null).gt("expires_at", new Date().toISOString()) : null,
    aiShown(me) ? readAiPlan(supabase) : PLAN_OFF,
  ]);
  const activeShareCount = activeShareLine(activeShares);
  const plus = plusPage?.view ?? null;
  // The won't-renew line's date (042): in the person's own zone and date format, the same on the server and in the
  // browser (no hydration mismatch).
  const plusDateTag = dateLocale(locale, (await headers()).get("accept-language"), me.profile?.country ?? null);
  const plusTimeZone = me.profile?.time_zone ?? "UTC";
  const pastReports = plus && plus.kind !== "plus" ? (reports?.count ?? 0) > 0 : false;
  const lettersLocked = lettersOn && plus !== null && plus.kind !== "plus";
  const hasLetters = lettersLocked ? (letterCount?.count ?? 1) > 0 : true;
  const tl = await getTranslations("letters");
  // Bo's row, also where Bo is off (the conversation stays theirs). A failed read keeps
  // Clear reachable, and the switch off: off is the default, and what the function reads.
  let boHas = false;
  let boReads = false;
  if (pageGate("bo-live") !== "hidden") {
    const [kept, settings] = await Promise.all([
      supabase.from("bo_messages").select("id").limit(1),
      supabase.from("user_settings").select("bo_reads_journal").maybeSingle(),
    ]);
    boHas = kept.error ? true : (kept.data ?? []).length > 0;
    boReads = (settings.data as { bo_reads_journal?: boolean } | null)?.bo_reads_journal === true;
  }

  return (
    // overflow-wrap inherits: any word in Me too long for its line may break rather than push the page sideways.
    // WebKit never hyphenates, so at 320 px with 200 % text Indonesian's long titles (Percakapanmu, keselamatanku)
    // overflowed by 26 px (the Web Tester, V9; UX: a mid-word break is accepted at that size). It only acts on a
    // word that can't fit, so normal sizes are unchanged. Those titles now carry soft hyphens (id.json,
    // largeText.test), so they break at "Percakapan-" / "keselama-" first; this stays for any other long word.
    <section data-testid="me-sections" className="space-y-8 [overflow-wrap:anywhere]">
      {/* No visible title (Vitor, 14 Nov): help comes first; screen readers still hear "Me". */}
      <h1 className="sr-only">{t("tabMe")}</h1>
      {/* Get help now (M8): at the top, on its own, AI or not; not repeated
          under Help (decision 128). */}
      <GetHelpNow country={me.profile?.country} testId="me-get-help" counted neutral />
      {/* The big card (board 6b): their own picture, this browser only. After help, which stays
          first on the web until Me follows board 1 (UX, F5). No App icon row on the web. */}
      {pageGate("me-picture-live") !== "hidden" && <MePicture uid={user.id} />}
      {/* Moodbow Plus (decision 246): always after help, never in front of it. */}
      {plusPage && <PlusInMe view={plusPage.view} price={plusPage.price} offer={plusPage.offer} dateLocaleTag={plusDateTag} timeZone={plusTimeZone} />}

      {aiShown(me) && (
        <AiSettings
          initial={{
            on: me.settings?.ai_enabled === true && hasCurrentConsent(me, "ai"),
            tone: isTone(me.settings?.tone) ? me.settings.tone : "warm",
            focus: FOCUS_AREAS.filter((a) => me.settings?.focus_areas?.includes(a)),
          }}
          consented={hasCurrentConsent(me, "ai")}
          credits={{ balance: me.credits?.balance ?? 0 }}
          plan={aiPlan.enabled ? aiPlan : null}
          bo={pageGate("bo-live") !== "hidden" && boSpeaks(locale)}
          boOff={me.settings?.bo_off === true}
        />
      )}
      {pastReports && (
        <section aria-labelledby="me-past-reports" className="rounded-3xl border border-border bg-surface p-[24px]">
          <h2 id="me-past-reports" className="text-lg font-medium text-text">
            <Link href="/app/me/reports" data-testid="me-past-reports" className={link}>
              {tm("pastReports")}
            </Link>
          </h2>
        </section>
      )}
      {/* Things that help me (1.2): its own page, with a minute to breathe. */}
      {pageGate("toolbox-live") !== "hidden" && (
        <section aria-labelledby="me-toolbox" className="rounded-3xl border border-border bg-surface p-[24px]">
          <h2 id="me-toolbox" className="text-lg font-medium text-text">
            <Link href="/app/me/toolbox" data-testid="me-toolbox" className={link}>
              {(await getTranslations("toolbox"))("meRow")}
            </Link>
          </h2>
        </section>
      )}
      {/* 1.4 F Routine: its own page; no subtitle (the app's strings). */}
      {pageGate("routine-live") !== "hidden" && (
        <section aria-labelledby="me-routine" className="rounded-3xl border border-border bg-surface p-[24px]">
          <h2 id="me-routine" className="text-lg font-medium text-text">
            <Link href="/app/me/routine" data-testid="me-routine" className={link}>
              {(await getTranslations("routine"))("title")}
            </Link>
          </h2>
        </section>
      )}
      {pageGate("safety-plan-live") !== "hidden" && (
        <section aria-labelledby="me-safety-plan" className="rounded-3xl border border-border bg-surface p-[24px]">
          {/* id's long "keselamatanku" (Rencana keselamatanku) ran 1 px past 320 px at 200 % text (the Web Tester, #450): it may break. */}
          <h2 id="me-safety-plan" className="min-w-0 text-lg font-medium text-text [overflow-wrap:anywhere]">
            <Link href="/app/me/safety-plan" data-testid="me-safety-plan" className={link}>
              {(await getTranslations("safetyPlan"))("title")}
            </Link>
          </h2>
        </section>
      )}
      {pageGate("appointment-live") !== "hidden" && (
        <section aria-labelledby="me-appointment" className="rounded-3xl border border-border bg-surface p-[24px]">
          <h2 id="me-appointment" className="text-lg font-medium text-text">
            <Link href="/app/me/appointment" data-testid="me-appointment" className={link}>
              {(await getTranslations("appointment"))("meRow")}
            </Link>
          </h2>
        </section>
      )}
      {shareOn && (
        <section aria-labelledby="me-share" className="rounded-3xl border border-border bg-surface p-[24px]">
          <h2 id="me-share" className="text-lg font-medium text-text">
            <Link href="/app/me/share" data-testid="me-share" className={link}>
              {(await getTranslations("shareMe"))("rowTitle")}
            </Link>
          </h2>
          {/* While any link is active, always said here (UX, the coercion defence). */}
          {activeShareCount !== null && (
            <p data-testid="me-share-active" className="mt-2 rounded-2xl bg-pill px-[14px] py-[10px] text-sm text-text">
              {(await getTranslations("shareMe"))("activeLine", { count: activeShareCount })}
            </p>
          )}
        </section>
      )}
      {lettersOn && (
        <section aria-labelledby="me-letters" className="rounded-3xl border border-border bg-surface p-[24px]">
          <h2 id="me-letters" className="text-lg font-medium text-text">
            {lettersLocked && !hasLetters ? (
              <LockedItem
                label={tl("meRow")}
                testId="me-letters-lock"
                className={`${link} inline-flex items-center gap-2 text-left`}
              />
            ) : (
              <Link href="/app/me/letters" data-testid="me-letters" className={`${link} inline-flex items-center gap-2`}>
                {tl("meRow")}
                {lettersLocked && <PlusLock />}
              </Link>
            )}
          </h2>
        </section>
      )}
      {pageGate("bo-live") !== "hidden" && <BoMeRow hasConversation={boHas} readsJournal={boReads} consented={canReflect(me)} />}
      <Reminder on={me.settings?.reminder_on ?? true} time={hhmm(me.settings?.reminder_time)} extra={extraReminders(plus, me.settings?.extra_reminder_times)} />
      <LanguageRegion
        initial={{ locale: routeLocale(me.profile?.locale ?? locale), country: me.profile?.country ?? "", time_zone: me.profile?.time_zone ?? "UTC" }}
        countries={countryOptions(locale)}
        zones={timeZoneOptions(me.profile?.time_zone)}
        languages={offeredLocales().map((code): [string, string] => [code, tc(`languageNames.${code}`)])}
      />
      <Appearance shortcuts={pageGate("shortcuts-live") !== "hidden"} palette={plus?.kind === "plus" && plus.until ? { until: plus.until } : plus?.kind === "past_due" ? { pastDue: true } : plus ? { locked: true } : null} />
      <YourData credits={me.credits?.balance ?? 0} uid={user.id} csv={pageGate("export-csv-live") !== "hidden"} ai={conditionMet("ai-live")} plusSource={plus?.kind === "plus" ? plus.source : plus?.kind === "past_due" ? "stripe" : null} pdf={plus?.kind === "plus" ? "plus" : plus ? "locked" : null} pictures={pageGate("pictures-live") !== "hidden"} routine={pageGate("routine-live") !== "hidden"} />
      {/* Import from another app (1.1 K), with Your data, where it's on. */}
      {pageGate("import-live") !== "hidden" && (
        <ImportData uid={user.id} today={me.today} dateLocaleTag={dateLocale(locale, (await headers()).get("accept-language"), me.profile?.country ?? null)} country={me.profile?.country} tags={pageGate("tags-live") !== "hidden"} />
      )}

      <section aria-labelledby="me-help" className="rounded-3xl border border-border bg-surface p-[24px]">
        <h2 id="me-help" className="text-lg font-medium text-text">
          {tm("meHelp")}
        </h2>
        <ul className="mt-4 space-y-3">
          <li>
            <Link href="/help" data-testid="me-faq" className={link}>
              {tm("meFaq")}
            </Link>
          </li>
          {/* The legal pages only where they're shown (their conditions). */}
          {pageGate("privacy-text-approved") !== "hidden" && (
            <li>
              <Link href="/privacy" data-testid="me-privacy" className={link}>
                {tm("mePrivacy")}
              </Link>
            </li>
          )}
          {pageGate("terms-text-approved") !== "hidden" && (
            <li>
              <Link href="/terms" data-testid="me-terms" className={link}>
                {tm("meTerms")}
              </Link>
            </li>
          )}
          <li>
            <a href={`mailto:${SUPPORT_EMAIL}`} data-testid="me-contact" className={link}>
              {tm("meContact")}
            </a>
          </li>
        </ul>
      </section>

      <SignOutButton uid={user.id} />
    </section>
  );
}
