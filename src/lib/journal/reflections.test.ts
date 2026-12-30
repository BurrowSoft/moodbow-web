import { beforeEach, describe, expect, it } from "vitest";
import { readReflections, reflectionLine, REFLECTIONS_MAX, REFLECTIONS_PAGE, shownOf } from "./reflections";

describe("reflectionLine: the first line of every reflection, whatever it's about", () => {
  it("the first line with text, trimmed", () => {
    expect(reflectionLine("  Taking the long way home sounds lovely.\nWhat made it feel right?")).toBe("Taking the long way home sounds lovely.");
    expect(reflectionLine("\n\n  Coffee with Mai.  \r\nMore.")).toBe("Coffee with Mai.");
  });
  it("one that names the help button is a line like any other; no text at all is null", () => {
    expect(reflectionLine('It sounds like a long day. "Want to talk to someone?" is there.\nRest well.')).toBe('It sounds like a long day. "Want to talk to someone?" is there.');
    expect(reflectionLine("   \n ")).toBeNull();
  });
});

describe("shownOf: See all's ?shown=, a whole number of pages", () => {
  it("at least one page, at most the cap, rounded up to a page", () => {
    expect(shownOf(undefined)).toBe(REFLECTIONS_PAGE);
    expect(shownOf("40")).toBe(40);
    expect(shownOf("41")).toBe(60);
    expect(shownOf("0")).toBe(REFLECTIONS_PAGE);
    expect(shownOf("-20")).toBe(REFLECTIONS_PAGE);
    expect(shownOf(["40"])).toBe(REFLECTIONS_PAGE);
    expect(shownOf("9999")).toBe(REFLECTIONS_MAX);
    expect(shownOf("99999")).toBe(REFLECTIONS_PAGE);
  });
});

type Result = { data: unknown; error: unknown };
const calls: { table: string; steps: [string, unknown[]][] }[] = [];
const client = (reflections: Result, entries: (ids: string[]) => Result) =>
  ({
    from(table: string) {
      const steps: [string, unknown[]][] = [];
      calls.push({ table, steps });
      const c: Record<string, unknown> = {};
      for (const s of ["select", "order", "limit", "in"]) c[s] = (...a: unknown[]) => (steps.push([s, a]), c);
      c.then = (done: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
        Promise.resolve(table === "ai_reflections" ? reflections : entries((steps.find(([s]) => s === "in")?.[1][1] as string[]) ?? [])).then(done, fail);
      return c;
    },
  }) as never;
const row = (i: number, body = `Line ${i}.\nMore.`, entry = `e${i}`) => ({ id: `r${i}`, entry_id: entry, body, created_at: `2026-11-${String(30 - (i % 28)).padStart(2, "0")}T10:00:00Z` });
const dated = (ids: string[]) => ({ data: ids.map((id) => ({ id, entry_date: `2026-11-${id.slice(1).padStart(2, "0").slice(-2)}` })), error: null });

beforeEach(() => {
  calls.length = 0;
});

describe("readReflections (RLS: the person's own)", () => {
  it("newest first (the reflection's time, then id), one more than asked to know if there are more", async () => {
    const read = await readReflections(client({ data: [row(1), row(2), row(3), row(4)], error: null }, dated), 3);
    expect(calls[0].table).toBe("ai_reflections");
    expect(calls[0].steps).toEqual([
      ["select", ["id, entry_id, body, created_at"]],
      ["order", ["created_at", { ascending: false }]],
      ["order", ["id", { ascending: false }]],
      ["limit", [4]],
    ]);
    expect(read).toEqual({
      rows: [
        { id: "r1", entryId: "e1", entryDate: "2026-11-01", line: "Line 1." },
        { id: "r2", entryId: "e2", entryDate: "2026-11-02", line: "Line 2." },
        { id: "r3", entryId: "e3", entryDate: "2026-11-03", line: "Line 3." },
      ],
      more: true,
    });
    // Only the shown rows' entries are read, for their dates.
    expect(calls[1]).toEqual({ table: "entries", steps: [["select", ["id, entry_date"]], ["in", ["id", ["e1", "e2", "e3"]]]] });
  });

  it("no more than asked: more is false; none at all: no entries read", async () => {
    expect((await readReflections(client({ data: [row(1)], error: null }, dated), 3))!.more).toBe(false);
    calls.length = 0;
    expect(await readReflections(client({ data: [], error: null }, dated), 3)).toEqual({ rows: [], more: false });
    expect(calls.map((c) => c.table)).toEqual(["ai_reflections"]);
  });

  it("only the first line of a reflection leaves the server for the list, never the rest of it", async () => {
    const read = await readReflections(client({ data: [row(1), row(2, "A long day.\nThe rest of it.")], error: null }, dated), 3);
    expect(read!.rows[1]).toEqual({ id: "r2", entryId: "e2", entryDate: "2026-11-02", line: "A long day." });
    expect(JSON.stringify(read)).not.toContain("The rest of it");
  });

  it("a reflection whose entry is gone isn't listed (it would open nothing)", async () => {
    const read = await readReflections(client({ data: [row(1), row(2)], error: null }, (ids) => dated(ids.filter((id) => id !== "e1"))), 3);
    expect(read!.rows.map((r) => r.id)).toEqual(["r2"]);
  });

  it("many entries are read in groups of 100 (each id is in the read's address)", async () => {
    const many = Array.from({ length: 250 }, (_, i) => row(i, `Line ${i}.`, `e${i}`));
    const read = await readReflections(client({ data: many, error: null }, dated), 250);
    expect(calls.filter((c) => c.table === "entries").map((c) => (c.steps[1][1][1] as string[]).length)).toEqual([100, 100, 50]);
    expect(read!.rows).toHaveLength(250);
  });

  it("a failed read is null, never a shorter list passed off as all of it", async () => {
    expect(await readReflections(client({ data: null, error: { message: "boom" } }, dated), 3)).toBeNull();
    expect(await readReflections(client({ data: [row(1)], error: null }, () => ({ data: null, error: { message: "boom" } })), 3)).toBeNull();
  });
});
