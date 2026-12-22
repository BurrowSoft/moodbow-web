// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { IntlMessageFormat } from "intl-messageformat";
import { describe, expect, it } from "vitest";
import { offeredLocales, routing } from "@/i18n/routing";
import en from "./en.json";
import th from "./th.json";

// Thai (1.1 F; offered with 1.4.6, decision 275, after the 9 Dec review and the Reviewer's safety check; a
// native read follows): kept in step with en.json so it can't drift while English changes.
const flatten = (obj: unknown, prefix = ""): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") Object.assign(out, flatten(v, key));
    else out[key] = String(v);
  }
  return out;
};
// A message's ICU arguments, from the parsed message (branch text isn't one), with
// their kind: Thai has no plural forms, so a plural and a plain {n} match, but a
// select must stay a select (a plain {range} would show the raw English value).
type Node = { type: number; value?: string; options?: Record<string, { value: Node[] }>; children?: Node[] };
const args = (msg: string) => {
  const names = new Set<string>();
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (n.type !== 0 && n.type !== 7 && n.value) names.add(`${n.value}:${n.type === 5 ? "select" : "value"}`);
      if (n.options) for (const o of Object.values(n.options)) walk(o.value);
      if (n.children) walk(n.children);
    }
  };
  walk(new IntlMessageFormat(msg, "en", undefined, { ignoreTag: true }).getAst() as Node[]);
  return [...names].sort();
};
const E = flatten(en);
const T = flatten(th);
// Thai "today" and "tomorrow", bare and with the word joiner where the app puts it (app #523), built from
// code points: today 0E27 0E31 0E19 | 0E19 0E35 0E49, tomorrow 0E1E 0E23 0E38 0E48 0E07 | 0E19 0E35 0E49.
const dayWord = (cps: number[], cut: number) => ({
  bare: String.fromCodePoint(...cps),
  joined: String.fromCodePoint(...cps.slice(0, cut), 0x2060, ...cps.slice(cut)),
});
const DAY_WORDS = [
  dayWord([0x0e27, 0x0e31, 0x0e19, 0x0e19, 0x0e35, 0x0e49], 3),
  dayWord([0x0e1e, 0x0e23, 0x0e38, 0x0e48, 0x0e07, 0x0e19, 0x0e35, 0x0e49], 5),
];
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe("th.json", () => {
  it("has exactly en.json's keys", () => {
    expect(Object.keys(T).sort()).toEqual(Object.keys(E).sort());
  });

  // Counts that can pass 999 group by the UI language (app #140): en and th
  // both say "1,200".
  it("large counts are grouped, not raw", () => {
    const say = (msg: string, values: Record<string, number | string>, locale: string) => new IntlMessageFormat(msg, locale).format(values) as string;
    for (const [locale, M] of [["en", E], ["th", T]] as const) {
      expect(say(M["me.importPreview"], { days: 1200, notes: 3400, first: "a", last: "b" }, locale), locale).toContain("1,200");
      expect(say(M["me.importPreview"], { days: 1200, notes: 3400, first: "a", last: "b" }, locale), locale).toContain("3,400");
      expect(say(M["me.importProgress"], { done: 1000, total: 5000 }, locale), locale).toContain("5,000");
      expect(say(M["me.importDone"], { days: 2000 }, locale), locale).toContain("2,000");
      for (const key of ["me.importSkipped", "me.importSkippedFuture", "me.importSkippedCap", "me.importSkippedTooLong", "timeline.timelineLoadedMore"]) {
        expect(say(M[key], { count: 1200 }, locale), `${locale} ${key}`).toContain("1,200");
      }
      expect(say(M["timeline.searchResultsCount"], { n: 1200 }, locale), locale).toContain("1,200");
      expect(say(M["share.shareDaysJournaled"], { n: 1200 }, locale), locale).toContain("1,200");
    }
    expect(say(E["timeline.searchResultsCount"], { n: 1 }, "en")).toBe("1 entry");
    expect(say(E["timeline.searchResultsCount"], { n: 1200 }, "en")).toBe("1,200 entries");
  });

  it("every Thai string uses the same placeholders as English", () => {
    for (const key of Object.keys(E)) expect(args(T[key]), key).toEqual(args(E[key]));
  });

  it("is offered and served (thai-offered-live, with the native read: decision 275)", () => {
    expect(offeredLocales()).toContain("th");
    expect(routing.locales).toContain("th");
  });

  // นัดหมาย is one word, but ICU (and so Chromium) may break it as นัด|หมาย: a 320 px title wrapped
  // "สำหรับการนัด / หมายของฉัน" (Web Tester, UX). A word joiner (U+2060) holds it together in every on-screen
  // string with it: titles, row labels and intros (UX), never in text that leaves the app (exports, shares,
  // emails). The app's same keys carry the same bytes (app_th.arb).
  it("keeps นัดหมาย whole with a word joiner on screen, never in an export", () => {
    const WJ = String.fromCharCode(0x2060);
    const APPT = "\u0E19\u0E31\u0E14" + WJ + "\u0E2B\u0E21\u0E32\u0E22";
    const joined = Object.keys(T).filter((key) => T[key].includes(APPT)).sort();
    expect(joined).toEqual(["appointment.intro", "appointment.meRow", "plus.rowAppointment", "plus.rowOwn", "routine.inAppointment", "routine.intro"]);
    for (const key of joined) {
      expect(T[key].split(APPT).length, key).toBe(2);
      expect(T[key], key).toContain(`นัด${WJ}หมาย`);
      expect(T[key].replace(WJ, ""), key).toContain("นัดหมาย");
    }
    expect(T["export.exportRoutineInAppointment"]).toContain("นัดหมาย");
    expect(T["export.exportRoutineInAppointment"]).not.toContain(WJ);
    // Every นัดหมาย but the export's is joined.
    for (const key of Object.keys(T)) if (key !== "export.exportRoutineInAppointment") expect(T[key], key).not.toContain("นัดหมาย");
    // And on every Thai Help page (UX: web only), so it never splits on screen anywhere.
    const help = path.join(process.cwd(), "content/help/th");
    for (const file of readdirSync(help).filter((f) => f.endsWith(".md"))) {
      // The "today" / "tomorrow" joiners have their own test below: only the appointment ones count here.
      const text = DAY_WORDS.reduce((t, w) => t.split(w.joined).join(w.bare), readFileSync(path.join(help, file), "utf8"));
      expect(text, file).not.toContain("นัดหมาย");
      expect(text.split(WJ).length - 1, file).toBe(text.split(`นัด${WJ}หมาย`).length - 1);
    }
  });

  // Thai "today" and "tomorrow" (app #523 rule, UX 22 Dec): the word joiner holds each one whole in text the
  // page draws. Plain on purpose: today.checkinTitle (plain in the app, which it twins), the day words in help
  // frontmatter (titles and summaries leave the page), and two help lines that quote an app label that is
  // plain in the app.
  it("keeps today and tomorrow whole with a word joiner on screen", () => {
    const WJ = String.fromCharCode(0x2060);
    const APPT = "\u0E19\u0E31\u0E14" + WJ + "\u0E2B\u0E21\u0E32\u0E22";
    const strip = (s: string) => [APPT, ...DAY_WORDS.map((w) => w.joined)].reduce((t, j) => t.split(j).join(""), s);
    // Every joiner in th.json sits inside one of the three joined words, and only the plain twin keeps a bare day word.
    for (const key of Object.keys(T)) expect(strip(T[key]), key).not.toContain(WJ);
    expect(Object.keys(T).filter((key) => DAY_WORDS.some((w) => T[key].includes(w.bare))).sort()).toEqual(["today.checkinTitle"]);
    expect(Object.keys(T).filter((key) => DAY_WORDS.some((w) => T[key].includes(w.joined))).length).toBe(15);
    const help = path.join(process.cwd(), "content/help/th");
    const bareBody: Record<string, number> = {};
    for (const file of readdirSync(help).filter((f) => f.endsWith(".md")).sort()) {
      const lines = readFileSync(path.join(help, file), "utf8").split("\n");
      const fmEnd = lines[0]?.replace(/\r$/, "") === "---" ? lines.findIndex((l, i) => i > 0 && l.replace(/\r$/, "") === "---") : -1;
      const front = lines.slice(0, fmEnd + 1).join("\n");
      const body = lines.slice(fmEnd + 1).join("\n");
      // Frontmatter keeps the day words plain (the appointment joiner in a title is older and allowed).
      for (const w of DAY_WORDS) expect(front, `${file} frontmatter`).not.toContain(w.joined);
      expect(strip(front), `${file} frontmatter`).not.toContain(WJ);
      expect(strip(body), file).not.toContain(WJ);
      const n = DAY_WORDS.reduce((sum, w) => sum + count(body, w.bare), 0);
      if (n) bareBody[file] = n;
    }
    expect(bareBody).toEqual({ "one-tap-check-in.md": 1, "reminders.md": 1 });
  });
});
