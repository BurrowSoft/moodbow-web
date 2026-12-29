import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/conditions", async (orig) => ({ ...(await orig<typeof import("@/lib/conditions")>()), pageGate: () => "live" }));
const { loadYearReview } = await import("./yearReviewData");

const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);

// The database's answers: at most 1,000 rows, whatever is asked for.
function client(tables: Record<string, object[]>) {
  const from = (table: string) => {
    const all = tables[table] ?? [];
    let first = 0;
    const query: Record<string, unknown> = {};
    for (const step of ["select", "eq", "gte", "lte", "order"]) query[step] = () => query;
    query.range = (at: number) => ((first = at), query);
    query.then = (done: (value: unknown) => unknown) => Promise.resolve({ data: all.slice(first, first + 1000), error: null }).then(done);
    return query;
  };
  return { from } as unknown as Parameters<typeof loadYearReview>[0];
}

describe("loadYearReview", () => {
  it("counts every tag of the year, also those past the database's 1,000 rows", async () => {
    const check_ins = Array.from({ length: 330 }, (_, i) => ({ local_date: day(i), mood: 4, sleep_hours: null, stress: null, exercise_minutes: null }));
    // Four different ones a day, and one that comes back only in the last days: the rows from 1,300 on.
    const check_in_tags = check_ins.flatMap(({ local_date }, i) => {
      const tags = ["a", "b", "c", "d"].map((name) => `${name} ${i}`);
      return [...tags, ...(i >= 325 ? ["Sailing"] : [])].map((tag) => ({ local_date, tag, created_at: `${local_date}T08:00:00Z` }));
    });
    expect(check_in_tags.findIndex((t) => t.tag === "Sailing")).toBeGreaterThan(1000);
    const review = await loadYearReview(client({ check_ins, check_in_tags }), "2026-12-15");
    expect(review).toMatchObject({ year: 2026, state: "ready" });
    expect(review?.state === "ready" && review.screens.find((s) => s.screen === "helped")).toEqual({ screen: "helped", helps: [], tags: ["Sailing"] });
  });
});
