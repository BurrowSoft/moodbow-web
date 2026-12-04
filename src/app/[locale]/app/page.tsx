import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { JournalUnavailable } from "@/components/JournalUnavailable";
import { SessionEnded } from "@/components/SessionEnded";
import { currentUser } from "@/lib/journal/currentUser";
import type { CheckIn } from "@/lib/journal/checkIn";
import { getMe } from "@/lib/journal/me";
import { POLICY_NOTICE_CONDITION, policyNoticeDate, policyNoticeToShow } from "@/lib/journal/policyNotice";
import { dateInSentence, dateLine, dateLocale, greetingKey, localHour } from "@/lib/journal/today";
import { PolicyNotice } from "./PolicyNotice";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CheckInCard } from "./CheckInCard";
import { EntryPreviews, type EntrySummary } from "./EntryPreviews";
import { tabMetadata } from "./pageMeta";
import { Link } from "@/i18n/navigation";
import { pageGate } from "@/lib/conditions";
import type { InsightRow } from "@/lib/journal/insights";
import { lastWeekStart } from "@/lib/journal/report";
import { sixDaysAfter, yourWeek, type YourWeekMoment } from "@/lib/journal/yourWeek";
import { YourWeekCard } from "./insights/YourWeekCard";
import { ToolboxCard } from "./ToolboxCard";
import { safetyPlanHasContent } from "./me/safety-plan/actions";
import { lettersGate } from "@/lib/plus/letters";
import { LetterCard } from "./LetterCard";
import { letterForToday, parseLetterRows } from "@/lib/journal/letters";
import { parseToolboxItems } from "@/lib/journal/toolbox";
import { SecurityNoticeRead } from "./SecurityNoticeRead";
import { JOURNAL_HEADING } from "@/lib/ui/journalLayout";
import { isLowMood } from "@/lib/journal/checkInSaved";
import { readPlusPage } from "@/lib/plus/page";
import { withTimeout } from "@/lib/ui/withTimeout";
import { flagsCrisis } from "@/lib/safety/crisis";
import { tagsFlagCrisis } from "@/lib/journal/tags";
import { CRISIS_KEYWORDS } from "@/lib/safety/keywords";
import { SetupLaterCard, TodayPlusCard } from "./TodayCards";
import { readCardTags } from "@/lib/journal/tagsData";
import { readCardRoutine } from "@/lib/journal/routineData";
import { GetHelpNow } from "@/components/SafetyCard";
import { parseShareLinks, shareNotes, SHARE_LINK_COLUMNS } from "@/lib/share/shareLinks";
import { ShareNotes } from "./ShareNotes";
import { previewToday, previewTodayQuery } from "@/lib/journal/previewToday";
import { reviewYear, yearCardIsNew, yearCardShows } from "@/lib/journal/yearReview";
import { YearTodayCard } from "./year/YearTodayCard";

// A stuck request ends here at the latest (UX, the timeout audit); each
// data call gives up after 15 s on its own (lib/supabase/deadline).
export const maxDuration = 30;
// The Plus card's reads on Today, as a whole: past this, Today shows no Plus card (never a reason
// for the check-in to wait). Under one data deadline plus Stripe's.
// (Not exported: a page file may export only Next's own fields.)
const PLUS_ON_TODAY_MS = 10_000;

export async function generateMetadata({ params }: PageProps<"/[locale]/app">): Promise<Metadata> {
  return tabMetadata("tabToday", (await params).locale);
}

// Today (M4): greeting + date line in the profile's time zone, today's
// check-in, "Write about your day" and today's entries. "Today" is
// get_me().today (the user's local date from the database), never the
// browser's or the server's clock. The layout has already checked the
// session, consents and onboarding.
export default async function TodayPage({ params, searchParams }: PageProps<"/[locale]/app">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const supabase = await createSupabaseServerClient();
  const { user, ended } = await currentUser(supabase);
  if (ended) return <SessionEnded />;
  if (!supabase || !user) return <JournalUnavailable />;
  const me = await getMe(supabase);
  if (!me) return <JournalUnavailable />;

  // Today's reads all need only `me`, so they start together (the Web Dev's LCP read, 12 Nov: each
  // one in turn cost a round trip to the database). Same reads, same results.
  // The milestone card moved to the top of Timeline's list (Vitor, 14 Nov).
  // Your week's and Plus's reads too, in the same round (UX, 14 Nov): one after another, a slow one
  // could push the render past maxDuration and take the check-in card and Write with it. Plus is
  // also capped as a whole (entitlements, then Stripe's own 8 s deadline): past it, no Plus card.
  const weekOn = pageGate("your-week-live") !== "hidden";
  const weekStart = lastWeekStart(me.today);
  const weekEnd = sixDaysAfter(weekStart);
  // Things that help (1.2): read whenever it's on, as a save here can make today low. A failed
  // read is no list at all: the card still offers a minute to breathe (UX), and nothing else.
  const toolboxOn = pageGate("toolbox-live") !== "hidden";
  // The safety plan link on a hard week (1.2, moved here with Your week; the PLAN's Today row): read
  // in the same round, not after the week is known, so it never adds a round trip on a hard week.
  const planOn = weekOn && pageGate("safety-plan-live") !== "hidden";
  // Letters (1.2): read with the rest; the body stays on the server (below).
  // Letters wait for Plus (lettersGate); the card on the day never asks about Plus itself.
  const lettersOn = lettersGate() !== "hidden";
  // Share your week (1.4 G): the notes about a link created or first opened (UX's coercion defence),
  // read with the rest. A failed read shows no note this time, and the next Today tries again.
  const shareOn = pageGate("trusted-share-live") !== "hidden";
  // The first check-in (A2, first-run-live): has this account ever checked in? One row is enough to
  // say yes. Read in the same round; a failed read is a yes, so the card is the usual one.
  const firstRunOn = pageGate("first-run-live") !== "hidden";
  const [checkIn, todaysEntries, requestHeaders, plusPage, weekRead, momentsRead, toolboxRead, planHas, lettersRead, shareRead, everRead] = await Promise.all([
    supabase.from("check_ins").select("local_date, mood, sleep_hours, sleep_quality, exercise_minutes, stress, updated_at").eq("local_date", me.today).maybeSingle(),
    // Today's entries, newest first (previews only; the editor loads the rest).
    supabase.from("entries").select("id, body, is_moment, entry_date, created_at").eq("entry_date", me.today).order("created_at", { ascending: false }),
    headers(),
    pageGate("plus") !== "hidden" ? withTimeout(readPlusPage(supabase, user.id, me.profile?.country, locale), PLUS_ON_TODAY_MS).catch(() => null) : null,
    // Your week: last week's check-ins (a mood counts) and moments (id and date only).
    weekOn ? supabase.from("check_ins").select("local_date, mood, sleep_hours, stress, exercise_minutes").gte("local_date", weekStart).lte("local_date", weekEnd) : null,
    weekOn ? supabase.from("entries").select("id, entry_date").eq("is_moment", true).gte("entry_date", weekStart).lte("entry_date", weekEnd) : null,
    toolboxOn ? supabase.from("toolbox_items").select("id, text, position").order("position") : null,
    planOn ? safetyPlanHasContent().catch(() => false) : false,
    lettersOn ? supabase.from("letters").select("id, body, written_on, opens_on, card_from, opened_at") : null,
    shareOn ? supabase.from("share_links").select(SHARE_LINK_COLUMNS) : null,
    firstRunOn ? supabase.from("check_ins").select("local_date").limit(1) : null,
  ]);
  const firstRun = Boolean(everRead && !everRead.error && Array.isArray(everRead.data) && everRead.data.length === 0);
  const shareNotesToShow = shareRead && !shareRead.error ? shareNotes(parseShareLinks(shareRead.data)) : [];
  const { data, error: checkInError } = checkIn;
  const { data: entries, error: entriesError } = todaysEntries;
  // Today always keeps check-in and Write, with errors beside them (specs/next-release.md).
  // A failed read shows the empty card with its error: saving it can't overwrite anything,
  // as a save with no known version is insert-only, and a check-in already there opens the
  // conflict dialog. Not reachable here: no session, or no get_me, as that spec says.
  // The key: the card reads `initial` only when it mounts, so a Try again that brings the real
  // row needs a new card. Unsaved choices stay, in CheckInDraft.
  const t = await getTranslations("today");
  const te = await getTranslations("entry");
  const timeZone = me.profile?.time_zone ?? "UTC";
  const dateLocaleTag = dateLocale(locale, requestHeaders.get("accept-language"), me.profile?.country ?? null);
  // Today's Plus card on first landing (1.3 §6 and the rulings): only for someone without Plus (never
  // with Plus, never past due), only when today's rows were read, and never on a day when anything
  // saved was flagged or was one of the two lowest faces. Help is always above it on the page.
  const plus = plusPage?.view ?? null;
  // Your week, for everyone (Insights become Plus, ruling 1): its hard-week help is never behind
  // Plus. A failed read, or a week it can't work out: no card, and the check-in is untouched. Moments
  // that couldn't be read only drop the moment line (the hard-week help comes from check-ins).
  // The app shows the same card above Write (Mobile Dev).
  let yourWeekCard: React.ReactNode = null;
  let hardWeek = false;
  if (weekRead && !weekRead.error) {
    let week: ReturnType<typeof yourWeek> = null;
    try {
      week = yourWeek((weekRead.data ?? []) as InsightRow[], me.today, ((momentsRead && !momentsRead.error ? momentsRead.data : null) ?? []) as YourWeekMoment[]);
    } catch {
      week = null;
    }
    hardWeek = week?.kind === "hard";
    if (week) yourWeekCard = <YourWeekCard week={week} country={me.profile?.country} dateLocaleTag={dateLocaleTag} planLink={hardWeek && planHas === true} />;
  }
  const flaggedToday = (entries ?? []).some((e) => flagsCrisis(String((e as { body?: unknown }).body ?? ""), CRISIS_KEYWORDS));
  // Never under a hard week's help either (the rule Your week brought with it).
  const plusCard = plus?.kind === "free" && !hardWeek && !checkInError && !entriesError && !flaggedToday && !isLowMood((data as CheckIn | null)?.mood) ? plus : null;
  // Setup after first use (1.3 §6): offered once there's a check-in, while the reminder is still off.
  const setupLater = Boolean(data) && me.settings?.reminder_on === false;
  // Tags on the check-in (tags-live): the day's and the person's recent ones.
  const cardTags = await readCardTags(supabase, me.today);

  // Your year in Moodbow (1.4 A): 1 December to 31 January, for everyone, never on a day an entry or
  // a tag is crisis-flagged (UX, 19 Nov: help, not a look-back), and not when that can't be checked
  // (an unread entries or tags read). "New" its first week. A Preview's ?today= stands in for the
  // date (never on Production).
  const yearToday = previewToday((await searchParams)?.today, me.today);
  const tagsUnread = pageGate("tags-live") !== "hidden" && cardTags.initialTags === null;
  const flaggedForYear = entriesError || tagsUnread ? null : flaggedToday || tagsFlagCrisis(cardTags.initialTags ?? [], CRISIS_KEYWORDS);
  const yearCard =
    pageGate("year-review-live") !== "hidden" && yearCardShows(yearToday, flaggedForYear)
      ? { year: reviewYear(yearToday), query: previewTodayQuery(yearToday, me.today), isNew: yearCardIsNew(yearToday) }
      : null;
  // Routine on the check-in (routine-live): the items and the day's ticks.
  const cardRoutine = await readCardRoutine(supabase, me.today);
  const toolbox = toolboxRead && !toolboxRead.error ? parseToolboxItems(toolboxRead.data) : null;
  // A letter from you (1.2), on its day: the oldest due one. Its text is matched here, before
  // anything renders, and stays on the server: the card gets a yes or no (the Reviewer's read).
  // A hard last week puts the help offer above it too. A failed read: no card.
  let letter: { id: string; writtenLabel: string; helpFirst: boolean } | null = null;
  if (lettersRead) {
    const letters = lettersRead.error ? [] : parseLetterRows(lettersRead.data);
    if (letterForToday(letters, me.today, false, () => false)) {
      // Your week's own read already judged last week (same round, above): reuse it; read again only
      // when Your week is off or its read failed (audit trial: no second sequential read).
      let hard = hardWeek;
      if (!weekRead || weekRead.error) {
        const start = lastWeekStart(me.today);
        const { data: week } = await supabase.from("check_ins").select("local_date, mood, sleep_hours, stress, exercise_minutes").gte("local_date", start).lte("local_date", sixDaysAfter(start));
        hard = yourWeek((week ?? []) as InsightRow[], me.today, [])?.kind === "hard";
      }
      const due = letterForToday(letters, me.today, hard, (text) => flagsCrisis(text, CRISIS_KEYWORDS))!;
      letter = { id: due.id, writtenLabel: dateLine(due.writtenOn, dateLocaleTag), helpFirst: due.helpFirst };
    }
  }

  // The notice of a privacy change, here and not everywhere: Today comes after consent and
  // setup, so it never meets someone on their first screen (UX, Reviewer).
  const notice = pageGate(POLICY_NOTICE_CONDITION) !== "hidden" ? policyNoticeToShow(me) : null;
  const noticeDate = notice && policyNoticeDate(notice.id);

  return (
    <section className="space-y-8">
      <Suspense fallback={null}>
        <SecurityNoticeRead supabase={supabase} uid={user.id} />
      </Suspense>
      {notice && <PolicyNotice key={notice.id} id={notice.id} slug={notice.slug} date={noticeDate ? dateInSentence(noticeDate, dateLocaleTag) : null} />}
      {/* Today's standing help (UX & PM, 13 Nov): a quiet lifebuoy at the header's end, always
          there whatever the cards show, opening Me's help card. A fixed 48 px, so at large text
          it takes no more room and Write under the date stays in the first view. */}
      <header className="flex items-start gap-[12px]">
        <div className="min-w-0 flex-1">
          {/* Focusable from code only: where focus goes when the milestone card is dismissed. */}
          <h1 id="today-title" tabIndex={-1} className={`${JOURNAL_HEADING} focus:outline-none`} data-testid="today-greeting">
            {t(greetingKey(localHour(timeZone)))}
          </h1>
          {/* Large text on a narrow screen: the date stops growing at about 200 %, as the help
              buttons do (decision 231), so Write below it is in the first view (Web Tester, #282). */}
          <p className="mt-1 text-muted max-[16em]:[font-size:min(1rem,max(10vw,32px))]" data-testid="today-date">
            {dateLine(me.today, dateLocaleTag)}
          </p>
          {/* Large text on a narrow screen (UX, 2026-11-12): the check-in card runs to ~1,400 px at
              320 px / 300 %, so Write is also offered here, in the first view. CSS only: em in a media
              query is the reader's own text size, so at 100 % this never shows, and nothing moves after
              load or depends on scripts. The card and the Write button below stay as they are. */}
          <Link
            href="/app/write"
            data-testid="today-write-top"
            className="mt-[8px] hidden min-h-[44px] max-w-full items-center font-medium text-accent underline underline-offset-4 [font-size:min(1rem,max(10vw,32px))] [overflow-wrap:anywhere] max-[16em]:inline-flex"
          >
            {te("writeButton")}
          </Link>
        </div>
        <GetHelpNow country={me.profile?.country} testId="today-help" counted neutral icon />
      </header>
      <CheckInCard
        key={checkInError ? "unread" : "read"}
        initial={(data as CheckIn | null) ?? null}
        uid={user.id}
        date={me.today}
        dateLocaleTag={dateLocaleTag}
        keepDraft
        loadFailed={Boolean(checkInError)}
        {...cardTags}
        {...cardRoutine}
        country={me.profile?.country}
        lateNote={pageGate("late-note-live") !== "hidden" ? { zone: me.profile?.time_zone ?? null } : null}
        firstRun={firstRun}
      />
      {/* Today's order (UX ruling, audit 14 Nov; the app and board 22): check-in → Your week (first,
          so its hard-week help is high) → Plus card → setup/reminder offer → things that help →
          a letter → entries → Write last. */}
      {/* Right under the check-in, before anything else: someone may have made a link on this
          account (UX). */}
      {shareNotesToShow.length > 0 && <ShareNotes notes={shareNotesToShow} />}
      {yourWeekCard}
      {yearCard && <YearTodayCard uid={user.id} year={yearCard.year} query={yearCard.query} isNew={yearCard.isNew} />}
      {plusCard && plusPage && <TodayPlusCard trial={plusCard.trial} price={plusPage.price} offer={plusPage.offer} date={me.today} />}
      {setupLater && <SetupLaterCard />}
      {toolboxOn && <ToolboxCard uid={user.id} today={me.today} todayMood={(data as CheckIn | null)?.mood ?? null} items={toolbox} />}
      {/* With letters on, always: a day's Not now may leave the help offer alone (LetterCard). */}
      {lettersOn && <LetterCard letter={letter} uid={user.id} today={me.today} country={me.profile?.country} />}
      {entriesError && (
        <p role="alert" data-testid="today-entries-error" className="font-medium text-accent">
          {t("errGeneric")}
        </p>
      )}
      {entries && entries.length > 0 && (
        <section aria-labelledby="today-entries-title">
          <h2 id="today-entries-title" className="text-lg font-medium text-text">
            {te("todayEntriesTitle")}
          </h2>
          <EntryPreviews entries={entries as EntrySummary[]} testIdPrefix="today-entry" from="/app" timeZone={me.profile?.time_zone ?? "UTC"} dateLocaleTag={dateLocaleTag} />
        </section>
      )}
      <Link
        href="/app/write"
        data-testid="today-write"
        className="inline-flex min-h-12 max-w-full items-center justify-center rounded-full bg-accent px-[32px] text-center font-medium text-on-accent hover:bg-accent-hover"
      >
        {te("writeButton")}
      </Link>
    </section>
  );
}
