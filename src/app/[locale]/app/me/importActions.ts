"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { EXERCISE_MINUTES, SLEEP_HOURS, SLEEP_QUALITIES } from "@/lib/journal/checkIn";
import { MAX_ENTRY_CHARS } from "@/lib/journal/entry";
import { getMe } from "@/lib/journal/me";
import { parseTags } from "@/lib/journal/tags";
import { IMPORT_BATCH, MAX_IMPORT_DAYS } from "@/lib/import/journalImport";
import { checksToAdd, ownCheck, type CheckThere, type ImportCheck } from "@/lib/import/dayChecks";
import { noteKey } from "@/lib/import/noteDedupe";
import { importCheckId } from "@/lib/import/uuidv5";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { pageGate } from "@/lib/conditions";

// Import from another journal (1.1 K): one batch of the plan the person
// confirmed in the browser. Never overwriting: what's already there is
// counted as skipped and left alone. The rows come from the browser, so
// they're checked again here; no note text is logged, and nothing about
// the file reaches the server. Errors carry counts only.

// written: what this batch actually added (the days, or the entry ids), so
// the summary and the crisis line count only real writes (reviewer #92 B5).
export type ImportBatchResult = { status: "ok"; written: string[]; skipped: number } | { status: "error" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toSignIn = async () => redirect({ href: "/sign-in", locale: await getLocale() });

async function signedIn() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return toSignIn();
  const me = await getMe(supabase);
  return me ? { supabase, uid: data.user.id, today: me.today, timeZone: me.profile?.time_zone ?? "UTC" } : null;
}

// Days' moods: a day that already has a check-in keeps ours (M5: its notes
// still come in through importEntries).
type ImportCheckIn = { date: string; mood: number; sleep_hours?: number; sleep_quality?: string; exercise_minutes?: number; stress?: number; tags?: string[] };

// The other values, when there: the check-in's own rules (as the form and
// upsert_check_in), checked again because the rows come from the browser.
const extrasOk = (d: ImportCheckIn) =>
  (d.sleep_hours === undefined || (SLEEP_HOURS as number[]).includes(d.sleep_hours)) &&
  (d.sleep_quality === undefined || (SLEEP_QUALITIES as readonly string[]).includes(d.sleep_quality)) &&
  (d.exercise_minutes === undefined || (EXERCISE_MINUTES as readonly number[]).includes(d.exercise_minutes)) &&
  (d.stress === undefined || (Number.isInteger(d.stress) && d.stress >= 1 && d.stress <= 5)) &&
  (d.tags === undefined || (Array.isArray(d.tags) && parseTags(JSON.stringify(d.tags)) !== null));

const dayOk = (d: ImportCheckIn, today: string) =>
  typeof d?.date === "string" && ISO.test(d.date) && d.date <= today && Number.isInteger(d.mood) && d.mood >= 1 && d.mood <= 5 && extrasOk(d);

export async function importCheckIns(days: ImportCheckIn[]): Promise<ImportBatchResult> {
  if (!Array.isArray(days) || days.length === 0 || days.length > IMPORT_BATCH) return { status: "error" };
  const ctx = await signedIn();
  if (!ctx) return { status: "error" };
  const { supabase, today } = ctx;
  if (!days.every((d) => dayOk(d, today))) return { status: "error" };
  const { data: existing, error } = await supabase.from("check_ins").select("local_date").in("local_date", days.map((d) => d.date));
  if (error) return { status: "error" };
  const have = new Set((existing ?? []).map((r) => (r as { local_date: string }).local_date));
  const written: string[] = [];
  for (const d of days) {
    if (have.has(d.date)) continue;
    const { error: writeError } = await supabase.rpc("upsert_check_in", {
      p_date: d.date,
      p_mood: d.mood,
      // Our own CSV export's values (1.1 P); none from other files.
      p_sleep_hours: d.sleep_hours ?? null,
      p_sleep_quality: d.sleep_quality ?? null,
      p_exercise_minutes: d.exercise_minutes ?? null,
      p_stress: d.stress ?? null,
      // No version: a new day. Read just above, so it isn't there; and
      // insert-only (migration 012, decision 209), so a check-in another
      // device saved in between is never overwritten: that day is skipped.
      p_expected_updated_at: null,
      p_insert_only: true,
    });
    if (writeError?.message.includes("check_in_exists")) continue;
    if (writeError) return { status: "error" };
    // The day's tags, after its check-in (tags-live). A refusal doesn't stop the import:
    // the check-in is in, and the tags can be added on the day.
    if (d.tags?.length && pageGate("tags-live") !== "hidden") await supabase.rpc("set_check_in_tags", { p_date: d.date, p_tags: d.tags });
    written.push(d.date);
  }
  return { status: "ok", written, skipped: days.length - written.length };
}

// Whether a day can have several check-ins: the server's word, the same one the app reads (get_app_config, many_checkins).
// Only a true is on; an answer without it (an older server) is off: then a day has one, as before. Asked once per import.
// "error": no answer. Never taken for off: a day saved as one check-in keeps it, and the file again doesn't mend that.
export async function severalCheckIns(): Promise<boolean | "error"> {
  const ctx = await signedIn();
  if (!ctx) return "error";
  const { data, error } = await ctx.supabase.rpc("get_app_config", { p_platform: "android" });
  if (error) return "error";
  return (data as { many_checkins?: unknown } | null)?.many_checkins === true;
}

// Days with their check-ins, one by one as the person would add them (check_in_add); what a day has stays as it is.
// kept: the days that stayed as they were. tooMany: check-ins a day had no room for.
export type ImportDayChecks = ImportCheckIn & { checks: ImportCheck[] };
export type ImportChecksResult = { status: "ok"; written: string[]; kept: string[]; tooMany: number } | { status: "error" };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// A file has at most this many rows for a day that anybody made by hand; more is refused, not cut.
const MAX_DAY_ROWS = 5000;
const checkOk = (c: ImportCheck, date: string) =>
  c?.date === date &&
  (c.time === null || (typeof c.time === "string" && TIME.test(c.time))) &&
  Number.isInteger(c.mood) && c.mood >= 1 && c.mood <= 5 &&
  Number.isInteger(c.order) && c.order >= 0 &&
  Number.isInteger(c.dup) && c.dup >= 0 &&
  (c.dayMood === undefined || Number.isInteger(c.dayMood)) &&
  (c.wholeDay === undefined || c.wholeDay === true) &&
  Array.isArray(c.tags) && parseTags(JSON.stringify(c.tags)) !== null;

export async function importDayChecks(days: ImportDayChecks[]): Promise<ImportChecksResult> {
  if (!Array.isArray(days) || days.length === 0 || days.length > IMPORT_BATCH) return { status: "error" };
  const ctx = await signedIn();
  if (!ctx) return { status: "error" };
  const { supabase, uid, today, timeZone } = ctx;
  if (!days.every((d) => dayOk(d, today) && Array.isArray(d.checks) && d.checks.length > 0 && d.checks.length <= MAX_DAY_ROWS && d.checks.every((c) => checkOk(c, d.date)))) return { status: "error" };
  const dates = days.map((d) => d.date);
  if (new Set(dates).size !== dates.length) return { status: "error" };
  const there = new Map<string, CheckThere[]>();
  // The day's row first: it says which single check-in is the day's own, and stands for a day that has no single ones yet.
  const { data: rows, error } = await supabase.from("check_ins").select("id, local_date, mood, created_at").in("local_date", dates);
  if (error) return { status: "error" };
  const own = new Map(((rows ?? []) as Parameters<typeof ownCheck>[0][]).map((r) => [r.local_date, r]));
  // Past the server's 1,000 rows: 100 days can have more.
  for (let from = 0; ; from += ROWS_PER_PAGE) {
    const { data, error: readError } = await supabase
      .from("day_check_ins")
      .select("id, local_date, day_time, mood")
      .in("local_date", dates)
      .order("id")
      .range(from, from + ROWS_PER_PAGE - 1);
    if (readError) return { status: "error" };
    const page = (data ?? []) as { id: string; local_date: string; day_time: string | null; mood: number }[];
    for (const c of page) there.set(c.local_date, [...(there.get(c.local_date) ?? []), { id: c.id, time: c.day_time, mood: c.mood, own: c.id === own.get(c.local_date)?.id }]);
    if (page.length < ROWS_PER_PAGE) break;
  }
  for (const [date, row] of own) if (!there.has(date)) there.set(date, [ownCheck(row, timeZone)]);

  const withTags = pageGate("tags-live") !== "hidden";
  const written: string[] = [];
  const kept: string[] = [];
  let tooMany = 0;
  for (const d of days) {
    // The ids are made here, from who is signed in: never the browser's.
    const file = await Promise.all(d.checks.map(async (c) => ({ ...c, id: await importCheckId(uid, c) })));
    const todo = checksToAdd(file, there.get(d.date) ?? []);
    tooMany += todo.tooMany;
    if (todo.kept) kept.push(d.date);
    for (const [n, c] of todo.add.entries()) {
      const minutes = c.time === null ? 0 : Number(c.time.slice(0, 2)) * 60 + Number(c.time.slice(3));
      const { error: writeError } = await supabase.rpc("check_in_add", {
        p_id: c.id,
        p_date: d.date,
        p_mood: c.mood,
        p_day_time: c.time,
        // Only its place among those with the same time, or none.
        p_made_at: new Date(Date.parse(`${d.date}T00:00:00Z`) + minutes * 60_000 + c.order).toISOString(),
        p_tags: withTags ? c.tags : [],
        // The day's own values, once; the server fills only empty ones.
        ...(n === 0 ? { p_sleep_hours: d.sleep_hours ?? null, p_sleep_quality: d.sleep_quality ?? null, p_exercise_minutes: d.exercise_minutes ?? null, p_stress: d.stress ?? null } : {}),
      });
      if (writeError?.message.includes("check_ins_too_many")) {
        // Filled from another phone or another import meanwhile: the rest of this day has no room, the import goes on.
        tooMany += todo.add.length - n;
        break;
      }
      if (writeError) return { status: "error" };
      if (!written.includes(d.date)) written.push(d.date);
    }
  }
  return { status: "ok", written, kept, tooMany };
}

// Notes as entries, with the ids the browser derived from the file (H1:
// UUIDv5), so a re-import finds them all and writes nothing. In the order
// given (date, then time), so the day's entries keep the file's order.
// The notes already in the account on the file's days (1.1 P "M1"), as
// counts per hashed (day, exact text): read once, before anything is
// written, so the plan can skip what's already there. Dates only in the
// requests (decision 196), no note text in the answer, paged past
// PostgREST's 1,000-row cap.
export type NoteCountsResult = { status: "ok"; counts: [string, number][] } | { status: "error" };
const DATES_PER_READ = 100;
const ROWS_PER_PAGE = 1000;
export async function existingNoteCounts(dates: string[]): Promise<NoteCountsResult> {
  if (!Array.isArray(dates) || dates.length > MAX_IMPORT_DAYS || !dates.every((d) => typeof d === "string" && ISO.test(d))) return { status: "error" };
  const ctx = await signedIn();
  if (!ctx) return { status: "error" };
  const counts = new Map<string, number>();
  for (let i = 0; i < dates.length; i += DATES_PER_READ) {
    const slice = dates.slice(i, i + DATES_PER_READ);
    for (let from = 0; ; from += ROWS_PER_PAGE) {
      const { data, error } = await ctx.supabase
        .from("entries")
        .select("entry_date, body")
        .in("entry_date", slice)
        .order("id")
        .range(from, from + ROWS_PER_PAGE - 1);
      if (error) return { status: "error" };
      const rows = (data ?? []) as { entry_date: string; body: string }[];
      for (const r of rows) {
        const key = await noteKey(r.entry_date, r.body);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      if (rows.length < ROWS_PER_PAGE) break;
    }
  }
  return { status: "ok", counts: [...counts] };
}

export async function importEntries(entries: { id: string; date: string; body: string; isMoment?: boolean }[]): Promise<ImportBatchResult> {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > IMPORT_BATCH) return { status: "error" };
  const ctx = await signedIn();
  if (!ctx) return { status: "error" };
  const { supabase, today } = ctx;
  if (
    !entries.every(
      (e) => typeof e?.id === "string" && UUID.test(e.id) && typeof e.date === "string" && ISO.test(e.date) && e.date <= today && typeof e.body === "string" && e.body.trim() !== "" && e.body.length <= MAX_ENTRY_CHARS,
    )
  )
    return { status: "error" };
  const { data: existing, error } = await supabase.from("entries").select("id").in("id", entries.map((e) => e.id));
  if (error) return { status: "error" };
  const have = new Set((existing ?? []).map((r) => (r as { id: string }).id));
  const written: string[] = [];
  for (const e of entries) {
    if (have.has(e.id)) continue;
    const { error: writeError } = await supabase.rpc("save_entry", {
      p_id: e.id,
      p_date: e.date,
      p_body: e.body,
      // Our own CSV export's moment column (1.1 P); false from other files.
      p_is_moment: e.isMoment === true,
      // New: read just above, so it isn't there (save_entry would otherwise update it).
      p_expected_updated_at: null,
    });
    if (writeError) return { status: "error" };
    written.push(e.id);
  }
  return { status: "ok", written, skipped: entries.length - written.length };
}
