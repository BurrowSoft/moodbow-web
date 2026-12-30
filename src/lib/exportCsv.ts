// Export as a spreadsheet (1.1 P, decision 201; specs/1.1-features.md §P):
// the journal as a CSV any spreadsheet opens, and that Moodbow's own import
// reads back identically. Made in the browser from export_my_data()'s JSON
// (the .txt and .json come from the same document); no AI reflections.
//
// One row per entry, oldest first (the JSON's order: by date, then
// created_at), with that day's check-in on each of its rows; a day with a
// check-in and no entry is one row with an empty note; an entry on a day
// without a check-in has empty check-in cells (so a re-import makes none).
// UTF-8 with a BOM (Excel then reads Thai), RFC 4180 quoting, CRLF rows,
// and every cell made safe from formula injection (lib/csvSafety).
import { neutralizeCell } from "./csvSafety";
import type { ExportDoc, Translate } from "./exportText";
import { checkCells } from "./journal/dayChecks";
import { tagsCsvCell } from "./journal/tags";

// The byte-order mark, written out so it's visible here.
export const BOM = String.fromCharCode(0xfeff);

// tags (UX, 11 Nov): the day's tags, joined by " | " (Daylio's separator), on each of its rows.
export const CSV_COLUMNS = ["date", "mood", "mood_word", "sleep_hours", "sleep_quality", "movement_minutes", "stress", "moment", "tags", "note"] as const;
// Routine (1.4 F; UX 18 Nov): one trailing column, only while the Routine flag is on (the existing
// cases are the flag-off file, export-csv.json's routineCases the flag-on one): that day's ticked
// item names in position order, joined and escaped as tags are.
export const ROUTINE_COLUMN = "routine";
// The last column, once the server's answer names day_check_ins: on the first row of a day with more than one check-in, all
// of them (lib/journal/dayChecks; export-csv.json's checkCases). Without that key the file is as it was, byte for byte.
export const CHECKS_COLUMN = "check_ins";

// RFC 4180: a cell with a quote, a comma or a line break is quoted, quotes
// doubled. Formula starts are neutralized first.
export function csvCell(value: string): string {
  const safe = neutralizeCell(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// ASCII digits, "." decimals, no trailing ".0" (as the .txt).
const num = (v: number | string | null) => (v === null || v === "" ? "" : String(Number(v)));

export function renderExportCsv(doc: ExportDoc, t: Translate, { routine = false }: { routine?: boolean } = {}): string {
  const checkIns = new Map((doc.check_ins ?? []).map((c) => [c.local_date, c]));
  const entriesByDay = new Map<string, NonNullable<ExportDoc["entries"]>>();
  for (const e of doc.entries ?? []) entriesByDay.set(e.entry_date, [...(entriesByDay.get(e.entry_date) ?? []), e]);
  const tagsByDay = new Map<string, string[]>();
  for (const t of doc.check_in_tags ?? []) tagsByDay.set(t.local_date, [...(tagsByDay.get(t.local_date) ?? []), t.tag]);
  const dates = [...new Set([...checkIns.keys(), ...entriesByDay.keys()])].sort();
  const routineByDay = new Map<string, string[]>();
  for (const item of [...(doc.routine ?? [])].sort((a, b) => a.position - b.position))
    for (const day of item.ticks ?? []) routineByDay.set(day, [...(routineByDay.get(day) ?? []), item.name]);

  const several = doc.day_check_ins;
  const checksByDay = new Map<string, NonNullable<ExportDoc["day_check_ins"]>>();
  // In the day's order: the server lists them so.
  for (const c of several ?? []) checksByDay.set(c.date, [...(checksByDay.get(c.date) ?? []), c]);

  const lines = [[...CSV_COLUMNS, ...(routine ? [ROUTINE_COLUMN] : []), ...(several ? [CHECKS_COLUMN] : [])].join(",")];
  for (const date of dates) {
    const c = checkIns.get(date);
    const day = c
      ? [String(c.mood), t(`today.mood${c.mood}`), num(c.sleep_hours), c.sleep_quality ?? "", num(c.exercise_minutes), num(c.stress)]
      : ["", "", "", "", "", ""];
    const entries = entriesByDay.get(date) ?? [];
    const rows = entries.length ? entries.map((e) => [e.is_moment ? "yes" : "", e.body]) : [["", ""]];
    const tags = tagsCsvCell(tagsByDay.get(date) ?? []);
    const ticked = routine ? [tagsCsvCell(routineByDay.get(date) ?? [])] : [];
    const checks = checksByDay.get(date) ?? [];
    const cell = checks.length > 1 ? checkCells(checks.map((c) => ({ time: c.time?.slice(0, 5) ?? null, mood: c.mood, tags: c.tags ?? [] }))) : "";
    rows.forEach(([moment, note], i) => lines.push([date, ...day, moment, tags, note, ...ticked, ...(several ? [i === 0 ? cell : ""] : [])].map(csvCell).join(",")));
  }
  return `${BOM}${lines.join("\r\n")}\r\n`;
}
