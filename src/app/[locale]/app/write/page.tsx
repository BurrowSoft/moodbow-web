import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { JournalUnavailable } from "@/components/JournalUnavailable";
import { SessionEnded } from "@/components/SessionEnded";
import { currentUser } from "@/lib/journal/currentUser";
import { getMe } from "@/lib/journal/me";
import { aiShown } from "@/lib/journal/ai";
import { isIsoDate } from "@/lib/journal/timeline";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { headers } from "next/headers";
import { BackLink } from "@/components/BackLink";
import { backLabel } from "@/lib/journal/backLabel";
import { originOf } from "@/lib/journal/origin";
import { dateLocale } from "@/lib/journal/today";
import { EntryEditor } from "../entries/EntryEditor";
import { pageGate } from "@/lib/conditions";
import { titledMetadata } from "../pageMeta";
import { readPlusView } from "@/lib/plus/view";

// A stuck request ends here at the latest (UX, the timeout audit); each
// data call gives up after 15 s on its own (lib/supabase/deadline).
export const maxDuration = 30;

export async function generateMetadata({ params }: PageProps<"/[locale]/app/write">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "entry" });
  return titledMetadata(t("entryNewTitle"), locale);
}

// A new entry (M4). Its id is made here, when the draft starts, so a save
// retried after a dropped connection can't create it twice. The editor
// picks up an unsaved draft from an earlier visit instead, with its id.
// ?date= (from a Timeline day, "Add an entry") starts it on that day;
// anything but today or earlier is ignored.
export default async function WritePage({ params, searchParams }: PageProps<"/[locale]/app/write">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const supabase = await createSupabaseServerClient();
  const { user, ended } = await currentUser(supabase);
  if (ended) return <SessionEnded />;
  if (!supabase || !user) return <JournalUnavailable />;
  const me = await getMe(supabase);
  if (!me) return <JournalUnavailable />;
  const asked = (await searchParams).date;
  const startDate = typeof asked === "string" && isIsoDate(asked) && asked <= me.today ? asked : me.today;
  const from = originOf((await searchParams).from);
  const tag = dateLocale(locale, (await headers()).get("accept-language"), me.profile?.country ?? null);
  // Writing prompts (1.1 I, decision 183): the prompt of the day the entry
  // starts on (today, or a Timeline day's ?date=), on every day, whatever was
  // written on it. The editor hides it if the date changes.
  const promptDate = pageGate("writing-prompts") !== "hidden" ? startDate : null;
  // The prompt library (Plus wave 2) only where the day's prompt is: with Plus all five groups;
  // without it, a failed renewal or Plus unreadable, its free group only (Hard days). Plus never
  // appears while writing (UX, 12 Nov): no lock or sheet on this page.
  let library: boolean | undefined;
  if (promptDate && pageGate("plus") !== "hidden") library = (await readPlusView(supabase, user.id))?.kind === "plus";
  // Prompts that follow your mood (1.4 E, mood-prompts-live; specs/1.4-features.md §E): the prompt
  // day's check-in mood. A mood that can't be read: none (the day's prompt as before). Plus as the
  // library reads it (no Plus flag: nobody has it).
  let moodPrompt: { mood: number | null; plus: boolean } | undefined;
  if (promptDate && pageGate("mood-prompts-live") !== "hidden") {
    const { data, error } = await supabase.from("check_ins").select("mood").eq("local_date", promptDate);
    const mood = error ? null : (((data ?? []) as { mood?: unknown }[])[0]?.mood ?? null);
    moodPrompt = { mood: typeof mood === "number" ? mood : null, plus: library === true };
  }
  return (
    <EntryEditor
      initial={null}
      newId={crypto.randomUUID()}
      uid={user.id}
      today={me.today}
      startDate={startDate}
      country={me.profile?.country}
      backTo={from}
      promptDate={promptDate}
      library={library}
      moodPrompt={moodPrompt}
      back={<BackLink href={from} label={await backLabel(from, tag, aiShown(me))} testId="nav-back" />}
      // Three good things (1.3, Ruling 9): offered from Write, a plain new entry only.
      goodThingsHref={pageGate("good-things-live") !== "hidden" ? "/app/write/good-things" : null}
    />
  );
}
