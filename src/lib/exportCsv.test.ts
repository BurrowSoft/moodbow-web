// @vitest-environment node
import { describe, expect, it } from "vitest";
import csvContract from "../../content/contracts/export-csv.json";
import fixture from "../../content/contracts/export_fixture.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";
import es from "@/messages/es.json";
import fr from "@/messages/fr.json";
import id from "@/messages/id.json";
import it_ from "@/messages/it.json";
import ptBr from "@/messages/pt-br.json";
import th from "@/messages/th.json";
import vi from "@/messages/vi.json";
import { BOM, CSV_COLUMNS, csvCell, renderExportCsv } from "./exportCsv";
import type { ExportDoc, Translate } from "./exportText";
import { parseCsv } from "./import/csv";
import { planImport } from "./import/journalImport";
import { checkCells } from "./journal/dayChecks";

// A translator over a messages file ("today.mood4").
const translator =
  (messages: object): Translate =>
  (key) =>
    key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages) as string;
const t = translator(en);
const TODAY = "2026-12-31";

const checkIn = (local_date: string, mood: number, over: object = {}) => ({ local_date, mood, sleep_hours: null, sleep_quality: null, exercise_minutes: null, stress: null, ...over });
let n = 0;
const entry = (entry_date: string, body: string, is_moment = false) => ({ id: `e${++n}`, entry_date, body, is_moment });
const doc = (check_ins: ExportDoc["check_ins"], entries: ExportDoc["entries"]): ExportDoc => ({
  format: "moodbow-export",
  format_version: 1,
  exported_at: "2026-10-21T09:00:00Z",
  account: { email: "a@example.com" },
  check_ins,
  entries,
});

// Every hard case in one journal.
const TRICKY = doc(
  [
    checkIn("2026-10-01", 4, { sleep_hours: "7.5", sleep_quality: "good", exercise_minutes: 30, stress: 2 }),
    checkIn("2026-10-02", 1, { sleep_hours: 0, exercise_minutes: 0 }),
    checkIn("2026-10-05", 5),
  ],
  [
    entry("2026-10-01", "Morning walk.", true),
    entry("2026-10-01", "Evening: tea, and \"a quiet\" talk.\r\nTwo lines.\r\n\r\n"),
    entry("2026-10-03", "- milk\n- eggs"),
    entry("2026-10-03", "=SUM(A1:A9) is not a formula here"),
    entry("2026-10-03", "'= starts with an apostrophe"),
    entry("2026-10-04", "  indented, with spaces at the end  "),
    entry("2026-10-04", "@mention +1 -1"),
    entry("2026-10-04", "Same words twice"),
    entry("2026-10-04", "Same words twice"),
    entry("2026-10-05", "วันนี้ไปเดินเล่นกับ Mai ✨", true),
  ],
);

// What "identical" means (§P): the same check-ins (date + all five values)
// and the same entries (date, text with \n line endings, moment, order).
function expectRoundTrip(source: ExportDoc) {
  const result = planImport(renderExportCsv(source, t), TODAY);
  if (result.status !== "ok") throw new Error(`import failed: ${JSON.stringify(result)}`);
  const { plan } = result;
  expect(plan.format).toBe("generic");
  const wantDays = (source.check_ins ?? []).map((c) => ({
    date: c.local_date,
    mood: c.mood,
    ...(c.sleep_hours !== null ? { sleep_hours: Number(c.sleep_hours) } : {}),
    ...(c.sleep_quality !== null ? { sleep_quality: c.sleep_quality } : {}),
    ...(c.exercise_minutes !== null ? { exercise_minutes: c.exercise_minutes } : {}),
    ...(c.stress !== null ? { stress: c.stress } : {}),
  }));
  expect(plan.days).toEqual(wantDays);
  const wantEntries = (source.entries ?? []).map((e) => ({ date: e.entry_date, body: e.body.replace(/\r\n?/g, "\n"), isMoment: e.is_moment }));
  expect(plan.entries.map((e) => ({ date: e.date, body: e.body, isMoment: e.isMoment === true }))).toEqual(wantEntries);
  return plan;
}

describe("renderExportCsv (1.1 P): the round trip through our own import", () => {
  it("every hard case comes back identical", () => {
    const plan = expectRoundTrip(TRICKY);
    // The same words twice on one day stay two entries (each its own id).
    expect(plan.entries.filter((e) => e.body === "Same words twice").map((e) => e.dup ?? 0)).toEqual([0, 1]);
    expect(plan.skipped).toEqual({ future: 0, tooLong: 0, olderDays: 0, olderEntries: 0 });
  });

  it("the shared export fixture comes back identical", () => {
    expectRoundTrip(fixture as unknown as ExportDoc);
  });

  it("bold, italics and lists keep their marks, so they come back as they were", () => {
    const source = doc([], [entry("2026-10-03", "**Shop**\n- *milk*\n1. tea")]);
    expect(renderExportCsv(source, t)).toContain("**Shop**\n- *milk*\n1. tea");
    expectRoundTrip(source);
  });

  it("an entry on a day without a check-in: blank check-in cells, and no check-in on re-import", () => {
    const plan = expectRoundTrip(doc([], [entry("2026-10-03", "Just words.")]));
    expect(plan.days).toEqual([]);
  });

  it("in Thai the mood word is Thai, and it still round-trips", () => {
    const csv = renderExportCsv(TRICKY, translator(th));
    expect(csv).toContain(`,${th.today.mood4},`);
    const result = planImport(csv, TODAY);
    expect(result.status === "ok" && result.plan.days.length).toBe(3);
  });
});

describe("renderExportCsv: the file", () => {
  const csv = renderExportCsv(TRICKY, t);
  const table = parseCsv(csv)!;

  it("UTF-8 BOM, the 9 columns, CRLF rows", () => {
    expect(csv.startsWith(BOM)).toBe(true);
    expect(table[0]).toEqual([...CSV_COLUMNS]);
    expect(csv.slice(1).split("\r\n")[0]).toBe("date,mood,mood_word,sleep_hours,sleep_quality,movement_minutes,stress,moment,tags,note");
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("one row per entry, oldest first, the day's check-in on each; a check-in alone is one row", () => {
    const rows = table.slice(1);
    expect(rows.map((r) => r[0])).toEqual(["2026-10-01", "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-03", "2026-10-03", "2026-10-04", "2026-10-04", "2026-10-04", "2026-10-04", "2026-10-05"]);
    expect(rows[0]).toEqual(["2026-10-01", "4", en.today.mood4, "7.5", "good", "30", "2", "yes", "", "Morning walk."]);
    expect(rows[1].slice(0, 8)).toEqual(["2026-10-01", "4", en.today.mood4, "7.5", "good", "30", "2", ""]);
    expect(rows[2]).toEqual(["2026-10-02", "1", en.today.mood1, "0", "", "0", "", "", "", ""]);
    expect(rows[3].slice(1, 7)).toEqual(["", "", "", "", "", ""]);
  });

  it("no AI reflections, ever", () => {
    const withAi = { ...TRICKY, ai_reflections: [{ entry_id: "e1", body: "A REFLECTION FROM THE MODEL", created_at: "x" }] };
    expect(renderExportCsv(withAi, t)).not.toContain("A REFLECTION FROM THE MODEL");
  });
});

describe("csvCell: RFC 4180 and formula injection", () => {
  it("quotes a cell with a quote, a comma or a line break, quotes doubled", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("two\r\nlines")).toBe('"two\r\nlines"');
  });

  it("every formula start (= + - @ tab CR) gets a ' and can't run in a spreadsheet", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tx")).toBe("'\tx");
    expect(csvCell("\rx")).toBe('"\'\rx"');
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
  });
});

// The app renders the same CSV (decision 201): export-csv.json, synced from
// the app's supabase/contracts, holds the cases both clients must match byte
// for byte (the BOM, CRLF rows, quoting, cell safety, each locale's mood
// words).
describe("export-csv.json (the contract the app's CSV export matches)", () => {
  // The contract's language codes: pt is the /pt-br route's.
  const MESSAGES: Record<string, object> = { en, th, fr, es, pt: ptBr, de, it: it_, vi, id };

  it("its mood words are this locale's mood labels, moods 1-5 in order", () => {
    for (const [locale, words] of Object.entries(csvContract.moodWords)) {
      const tl = translator(MESSAGES[locale]);
      expect([1, 2, 3, 4, 5].map((mood) => tl(`today.mood${mood}`)), locale).toEqual(words);
    }
  });

  // The contract's cases are in English and Thai. Every other language is the
  // same file, byte for byte, with only the mood_word cells in its own words.
  it.each(Object.keys(csvContract.moodWords))("%s: the whole file, with this language's mood words", (locale) => {
    const words = (csvContract.moodWords as Record<string, string[]>)[locale];
    for (const c of csvContract.cases.filter((x) => x.locale === "en")) {
      const expected = c.csv.replace(/^(\uFEFF?\d{4}-\d{2}-\d{2},([1-5]),)[^,]*,/gm, (_, start: string, mood: string) => `${start}${words[Number(mood) - 1]},`);
      expect(renderExportCsv(c.input as unknown as ExportDoc, translator(MESSAGES[locale])), c.name).toBe(expected);
    }
  });

  for (const c of csvContract.cases) {
    it(`renders "${c.name}" byte for byte`, () => {
      expect(renderExportCsv(c.input as unknown as ExportDoc,translator(MESSAGES[c.locale]))).toBe(c.csv);
    });
  }
});

// A day with several check-ins: one more column, once the server names them (written by hand in the app).
describe("renderExportCsv: a day's check-ins", () => {
  for (const c of csvContract.checkCases) {
    it(`renders "${c.name}" byte for byte`, () => {
      expect(renderExportCsv(c.input as unknown as ExportDoc, t, { routine: "routine" in c && c.routine === true })).toBe(c.csv);
    });
  }

  it("without the server's word for them the file is as it was", () => {
    const before = { ...csvContract.checkCases[0].input, day_check_ins: undefined };
    expect(renderExportCsv(before as unknown as ExportDoc, t).split("\r\n")[0].endsWith(",note")).toBe(true);
  });

  it("read back, every check-in is there, and written again the cells are the same", () => {
    for (const c of csvContract.checkCases) {
      const back = planImport(c.csv, TODAY, { tags: true });
      if (!c.input.check_ins) continue;
      if (back.status !== "ok") throw new Error(c.name);
      // The import takes a tag of a check-in only when the day's own tags column has it (one case leaves that empty).
      const cells = parseCsv(c.csv)!
        .slice(1)
        .filter((r) => r.at(-1))
        .map((r) => r.at(-1)!.replace(/^'/, ""))
        .map((x) => (parseCsv(c.csv)!.slice(1).some((r) => r[8] !== "") ? x : x.replace(/((?:-|\d\d:\d\d) \d) [^|]+?(?= \||$)/g, "$1")));
      const byDay = new Map<string, typeof back.checks>();
      for (const k of back.checks) byDay.set(k.date, [...(byDay.get(k.date) ?? []), k]);
      expect([...byDay.values()].filter((d) => d.length > 1).map((d) => checkCells(d)), c.name).toEqual(cells);
    }
  });
});

// export-csv.json at the app's 586c90e: only day data has rows; Plus (030, the entitlements row)
// is JSON only, never a column.
describe("renderExportCsv: Plus is never a column", () => {
  it("the same file with or without plus in the JSON", () => {
    const withPlus = { ...(fixture as unknown as ExportDoc), plus: { source: "stripe", status: "active", current_period_end: "2027-01-01T00:00:00Z" } } as unknown as ExportDoc;
    expect(renderExportCsv(withPlus, t)).toBe(renderExportCsv(fixture as unknown as ExportDoc, t));
  });
});
