// The readable export (moodbow-journal.txt), rendered in the browser from
// export_my_data()'s JSON. The layout is the shared contract
// content/contracts/export-text.md (from moodbow-app): the app renders the
// same bytes, and both test that export_fixture.json gives
// export_fixture.txt exactly.

import { localDay } from "./journal/account";
import { withoutMarks } from "./journal/textMarks";

// A translator for the user's language: t("namespace.key", { … }).
export type Translate = (key: string, values?: Record<string, string>) => string;

type CheckInRow = { local_date: string; mood: number; sleep_hours: number | string | null; sleep_quality: "poor" | "okay" | "good" | null; exercise_minutes: number | null; stress: number | null };
type EntryRow = { id: string; entry_date: string; body: string; is_moment: boolean };
type ReflectionRow = { entry_id: string | null; body: string; created_at: string };
type MemoryRow = { fact: string };

export type ExportDoc = {
  format: string;
  format_version: number;
  exported_at: string;
  // No email for an account started without one (decision 216).
  account?: { email?: string | null } | null;
  check_ins?: CheckInRow[];
  entries?: EntryRow[];
  // Tags on a check-in (the app's migration 029): each day's, in the order added.
  check_in_tags?: { local_date: string; tag: string }[];
  // The single check-ins, in the day's order; no such key: the server keeps one a day.
  day_check_ins?: { date: string; time: string | null; mood: number; tags?: string[] | null }[] | null;
  // The goals of My year (the app's migration 083), in the server's order.
  year_goals?: { text: string; year: number; created_on: string; reached_on?: string | null; steps?: { day: string; note?: string | null }[] | null }[];
  // 1.4 F (the app's migration 038): the person's routine items, by position, each with its ticked days.
  routine?: { name: string; position: number; in_appointment: boolean; started_on: string; created_at?: string; ticks: string[] }[];
  // 1.2 (the app's migrations 025, 026, 027): each in the server's order, never re-sorted.
  things_that_help?: { text: string }[];
  safety_plan?: {
    warning_signs?: string | null;
    distractions?: string | null;
    surroundings?: string | null;
    people?: { section: string; name: string; phone?: string | null }[];
  } | null;
  letters?: { body: string; written_on: string; opens_on: string; opened_at: string | null }[];
  // Suggest an idea (the app's migration 048), in the server's order (created_at). Only these fields are rendered:
  // reply_with_care, status, lang and seen_reply_at stay in the JSON (UX, 30 Nov).
  suggestions?: { body: string; created_at: string; reply_body?: string | null; replied_at?: string | null }[];
  // The profile's zone: the suggestions' dates are its calendar days, as the file names are.
  profile?: { time_zone?: string | null } | null;
  ai_reflections?: ReflectionRow[];
  ai_memories?: MemoryRow[];
  // `plus` (030) and the rest of the account are JSON only (the contract): never rendered.
};

// Only format 1 of moodbow-export: anything else is refused (no partial
// text; the JSON is still offered).
export const canRenderText = (doc: unknown): doc is ExportDoc =>
  !!doc && typeof doc === "object" && (doc as ExportDoc).format === "moodbow-export" && (doc as ExportDoc).format_version === 1;

// ASCII digits, "." decimals, no trailing ".0", in every language.
const num = (v: number | string) => String(Number(v));

// exported_at in UTC, "YYYY-MM-DD HH:MM UTC", seconds truncated.
export function exportedWhen(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

// Bodies: \r\n and \r → \n, then trailing blank lines (empty, or only
// spaces/tabs) removed. Leading blank lines and line-end spaces stay.
export function cleanBody(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 0 && /^[ \t]*$/.test(lines[lines.length - 1])) lines.pop();
  return lines.join("\n");
}

// A line break found in something that has one line is shown as a space.
const oneLine = (text: string) => text.replace(/\r\n|\r|\n/g, " ");

const QUALITY = { poor: "today.sleepPoor", okay: "today.sleepOkay", good: "today.sleepGood" } as const;

export function renderExportText(doc: ExportDoc, t: Translate): string {
  const field = (label: string, value: string) => t("export.exportField", { label, value });
  const blocks: string[] = [];
  // The contract (decision 216): an account with no email (null, missing or
  // blank after trimming) is "not backed up yet", never "Account: " alone.
  const email = doc.account?.email;
  const accountLine = email && email.trim() ? t("export.exportAccount", { email }) : t("export.exportAccountNotBackedUp");

  blocks.push(
    [
      t("export.exportTitle"),
      t("export.exportExported", { when: exportedWhen(doc.exported_at) }),
      accountLine,
      t("export.exportPrivateNote"),
    ].join("\n"),
  );

  const checkIns = doc.check_ins ?? [];
  const tagsByDay = new Map<string, string[]>();
  for (const t of doc.check_in_tags ?? []) tagsByDay.set(t.local_date, [...(tagsByDay.get(t.local_date) ?? []), t.tag]);
  const moodField = (mood: number) => field(t("export.exportMood"), t("export.exportMoodValue", { label: t(`today.mood${mood}`), value: num(mood) }));
  // A day with several check-ins: one line each under the day's own, with its time and its own tags.
  const checksByDay = new Map<string, NonNullable<ExportDoc["day_check_ins"]>>();
  for (const c of doc.day_check_ins ?? []) checksByDay.set(c.date, [...(checksByDay.get(c.date) ?? []), c]);
  const singleLines = (date: string) => {
    const all = checksByDay.get(date) ?? [];
    if (all.length < 2) return [];
    return all.map((c) => [`  ${c.time?.slice(0, 5) ?? t("export.oneNoTime")}`, moodField(c.mood), ...(c.tags?.length ? [field(t("export.exportTags"), c.tags.join(", "))] : [])].join(" · "));
  };
  if (checkIns.length > 0) {
    const lines = checkIns.map((c) => {
      const parts = [c.local_date, moodField(c.mood)];
      if (c.sleep_hours !== null && c.sleep_hours !== undefined) {
        const hours = t("today.sleepHours", { hours: num(c.sleep_hours) });
        parts.push(field(t("export.exportSleep"), c.sleep_quality ? t("export.exportSleepValue", { hours, quality: t(QUALITY[c.sleep_quality]) }) : hours));
      } else if (c.sleep_quality) {
        parts.push(field(t("export.exportSleep"), t(QUALITY[c.sleep_quality])));
      }
      if (c.exercise_minutes !== null && c.exercise_minutes !== undefined) {
        const m = Number(c.exercise_minutes);
        parts.push(field(t("export.exportExercise"), m === 0 ? t("today.exerciseNone") : m === 90 ? t("today.exercise90") : t("today.exerciseMinutes", { minutes: num(m) })));
      }
      if (c.stress !== null && c.stress !== undefined) parts.push(field(t("export.exportStress"), t("export.exportOfFive", { value: num(c.stress) })));
      // The day's tags, last, in the order added ("Tags: Walk, Rain"; UX, 11 Nov).
      const tags = tagsByDay.get(c.local_date);
      if (tags?.length) parts.push(field(t("export.exportTags"), tags.join(", ")));
      return [parts.join(" · "), ...singleLines(c.local_date)].join("\n");
    });
    blocks.push([t("export.exportCheckins"), ...lines].join("\n"));
  }

  const entries = doc.entries ?? [];
  if (entries.length > 0) {
    // To read, so without the stars of bold and italic words; the JSON and the spreadsheet keep them.
    const items = entries.map((e) => `${e.entry_date}${e.is_moment ? ` · ★ ${t("entry.momentBadge")}` : ""}\n${withoutMarks(cleanBody(e.body))}`);
    blocks.push(`${t("export.exportEntries")}\n${items.join("\n\n")}`);
  }

  // 1.2 Things that help me (025): one line per item; an item holds no line break, and one found
  // is shown as a space.
  const helps = doc.things_that_help ?? [];
  if (helps.length > 0) blocks.push([t("export.exportThingsThatHelp"), ...helps.map((h) => `- ${h.text.replace(/\r\n|\r|\n/g, " ")}`)].join("\n"));

  // 1.4 Routine (038; UX 18 Nov): only when there are items, in the server's order (position). Each
  // item on one line (a line break in a name shows as a space), its start date and, if opted in,
  // the appointment note; then every ticked day, or "Not ticked yet". Never a mood or a pattern.
  const routine = doc.routine ?? [];
  if (routine.length > 0) {
    const items = routine.map((r) => {
      const head = [`- ${r.name.replace(/\r\n|\r|\n/g, " ")}`, t("export.exportRoutineStarted", { date: r.started_on }), ...(r.in_appointment ? [t("export.exportRoutineInAppointment")] : [])].join(" · ");
      const ticks = r.ticks ?? [];
      return `${head}\n  ${ticks.length > 0 ? t("export.exportRoutineTicked", { dates: ticks.join(", ") }) : t("export.exportRoutineNoTicks")}`;
    });
    blocks.push([t("export.exportRoutine"), ...items].join("\n"));
  }

  // My goals (083): each with its year and its days, then its steps, a line each. Color, time and place are in the JSON only.
  const goals = doc.year_goals ?? [];
  if (goals.length > 0) {
    const items = goals.map((g) =>
      [
        [`- ${oneLine(g.text)}`, String(g.year), t("export.exportRoutineStarted", { date: g.created_on }), ...(g.reached_on ? [t("export.exportYearGoalReached", { date: g.reached_on })] : [])].join(" · "),
        ...(g.steps ?? []).map((s) => [`  ${s.day}`, ...(s.note?.trim() ? [oneLine(s.note)] : [])].join(" · ")),
      ].join("\n"),
    );
    blocks.push([t("export.exportYearGoals"), ...items].join("\n"));
  }

  // 1.2 My safety plan (026): each part that has something in it, in the plan's order. The
  // toolbox list has its own section; the helpline is read live and isn't the person's data.
  const plan = doc.safety_plan;
  if (plan) {
    const text = (value: string | null | undefined) => cleanBody(value ?? "");
    const people = (section: string) => (plan.people ?? []).filter((p) => p.section === section).map((p) => (typeof p.phone === "string" ? `- ${p.name} · ${p.phone}` : `- ${p.name}`));
    const parts: string[] = [];
    if (text(plan.warning_signs).trim()) parts.push(`${t("export.exportPlanWarningSigns")}\n${text(plan.warning_signs)}`);
    if (text(plan.distractions).trim()) parts.push(`${t("export.exportPlanDistractions")}\n${text(plan.distractions)}`);
    if (people("people").length > 0) parts.push([t("export.exportPlanPeople"), ...people("people")].join("\n"));
    if (people("professionals").length > 0) parts.push([t("export.exportPlanProfessionals"), ...people("professionals")].join("\n"));
    if (text(plan.surroundings).trim()) parts.push(`${t("export.exportPlanSurroundings")}\n${text(plan.surroundings)}`);
    if (parts.length > 0) blocks.push(`${t("export.exportSafetyPlan")}\n${parts.join("\n\n")}`);
  }

  // 1.2 Letters to future me (027): the person's own copy, a locked letter's text included,
  // marked while it's unopened. opens_on is the server's, never computed here.
  const letters = doc.letters ?? [];
  if (letters.length > 0) {
    // Unopened: opened_at null or missing, as the app reads it.
    const items = letters.map((l) => `${!l.opened_at ? `${l.written_on} ${t("export.exportLetterLocked", { date: l.opens_on })}` : l.written_on}\n${cleanBody(l.body)}`);
    blocks.push(`${t("export.exportLetters")}\n${items.join("\n\n")}`);
  }

  // My suggestions (048; export-text.md §8): each one, and the team's reply under it when there is one. Dates are the
  // calendar day in the profile's time zone (UTC if missing or unknown: localDay), as the file names are. Nothing
  // in the text says a suggestion was flagged.
  const suggestions = doc.suggestions ?? [];
  if (suggestions.length > 0) {
    const zone = typeof doc.profile?.time_zone === "string" ? doc.profile.time_zone : "UTC";
    const items = suggestions.map((s) =>
      [
        localDay(s.created_at, zone),
        cleanBody(s.body),
        ...(typeof s.reply_body === "string" ? [t("export.exportSuggestionReply", { date: localDay(String(s.replied_at ?? ""), zone) }), cleanBody(s.reply_body)] : []),
      ].join("\n"),
    );
    blocks.push(`${t("export.exportSuggestions")}\n${items.join("\n\n")}`);
  }

  const reflections = doc.ai_reflections ?? [];
  if (reflections.length > 0) {
    const dateOf = new Map(entries.map((e) => [e.id, e.entry_date]));
    const items = reflections.map((r) => {
      const date = (r.entry_id && dateOf.get(r.entry_id)) || new Date(r.created_at).toISOString().slice(0, 10);
      return `${t("export.exportReflectionOn", { date })}\n${cleanBody(r.body)}`;
    });
    blocks.push(`${t("export.exportReflections")}\n${items.join("\n\n")}`);
  }

  const memories = doc.ai_memories ?? [];
  if (memories.length > 0) blocks.push([t("export.exportMemories"), ...memories.map((m) => `- ${m.fact}`)].join("\n"));

  return `${blocks.join("\n\n")}\n`;
}
