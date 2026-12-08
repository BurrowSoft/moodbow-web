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
    const joined = Object.keys(T).filter((key) => T[key].includes(WJ)).sort();
    expect(joined).toEqual(["appointment.intro", "appointment.meRow", "plus.rowAppointment", "plus.rowOwn", "routine.inAppointment", "routine.intro"]);
    for (const key of joined) {
      expect(T[key].split(WJ).length, key).toBe(2);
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
      const text = readFileSync(path.join(help, file), "utf8");
      expect(text, file).not.toContain("นัดหมาย");
      expect(text.split(WJ).length - 1, file).toBe(text.split(`นัด${WJ}หมาย`).length - 1);
    }
  });
});
