// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readTagsBetween } from "./insightsData";

type Row = { local_date: string; tag: string; created_at: string };
const rows = Array.from({ length: 2300 }, (_, i): Row => ({ local_date: "2026-05-01", tag: `t${i}`, created_at: "2026-05-01T08:00:00Z" }));

// The database's answers: at most 1,000 rows, whatever is asked for.
function client(all: Row[], failAt = -1) {
  const asked: string[] = [];
  const query = {
    lte: (_: string, v: string) => (asked.push(`<= ${v}`), query),
    gte: (_: string, v: string) => (asked.push(`>= ${v}`), query),
    order: (c: string) => (asked.push(c), query),
    range: async (from: number, to: number) => (from === failAt ? { data: null, error: { message: "boom" } } : { data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }),
  };
  return { asked, supabase: { from: () => ({ select: () => query }) } as unknown as Parameters<typeof readTagsBetween>[0] };
}

describe("readTagsBetween", () => {
  it("reads every tag of the period, also past the database's 1,000 rows, in an order that stays the same", async () => {
    const { asked, supabase } = client(rows);
    expect(await readTagsBetween(supabase, "2026-01-01", "2026-12-31")).toEqual(rows);
    expect(asked.slice(0, 5)).toEqual(["<= 2026-12-31", ">= 2026-01-01", "local_date", "created_at", "tag"]);
  });

  it("all time has no beginning; exactly one full page ends with an empty one", async () => {
    const { asked, supabase } = client(rows.slice(0, 1000));
    expect(await readTagsBetween(supabase, null, "2026-12-31")).toHaveLength(1000);
    expect(asked.some((a) => a.startsWith(">="))).toBe(false);
  });

  it("a page that can't be read: nothing, never a part", async () => {
    expect(await readTagsBetween(client(rows, 1000).supabase, null, "2026-12-31")).toBeNull();
  });
});
