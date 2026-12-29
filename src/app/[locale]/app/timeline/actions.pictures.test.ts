// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryThumbs } from "@/lib/journal/pictures";

// loadTimeline puts each entry's first thumbnails and its number of pictures beside its text.
let live = "live";
let answer: Map<string, EntryThumbs> | null = null;
const read = vi.fn<(client: unknown, ids: string[]) => Promise<Map<string, EntryThumbs> | null>>(async () => answer);
const entry = (id: string) => ({ id, preview: "A walk.", is_moment: true, created_at: "2026-10-02T09:00:00Z", updated_at: "2026-10-02T09:00:00Z" });
const DAYS = [
  { local_date: "2026-10-02", check_in: null, entries: [entry("e1"), entry("e2")], entry_count: 2 },
  { local_date: "2026-10-01", check_in: null, entries: [entry("e3")], entry_count: 1 },
];
vi.mock("@/lib/journal/pictures", () => ({ readEntryThumbs: (client: unknown, ids: string[]) => read(client, ids) }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: async () => ({ data: structuredClone(DAYS), error: null }) }) }));
vi.mock("@/lib/conditions", () => ({ pageGate: (id: string) => (id === "pictures-live" ? live : "hidden") }));
const { loadTimeline } = await import("./actions");
const entries = async () => {
  const page = await loadTimeline(null, false);
  return page.status === "ok" ? page.days.flatMap((d) => d.entries) : null;
};

beforeEach(() => {
  live = "live";
  answer = null;
  read.mockClear();
});

describe("loadTimeline: the entries' pictures", () => {
  it("one read for the page's entries; each with pictures gets its thumbnails and their number", async () => {
    answer = new Map([["e2", { thumbs: ["a", "b", "c", "d"], count: 9 }]]);
    const [first, second, third] = (await entries())!;
    expect(read.mock.calls.map(([, ids]) => ids)).toEqual([["e1", "e2", "e3"]]);
    expect(second).toMatchObject({ thumbs: ["a", "b", "c", "d"], pictures: 9 });
    for (const e of [first, third]) {
      expect(e).not.toHaveProperty("thumbs");
      expect(e).not.toHaveProperty("pictures");
    }
  });
  it("they can't be read: the entries without them, never an error", async () => {
    expect((await entries())!.map((e) => e.thumbs)).toEqual([undefined, undefined, undefined]);
  });
  it("pictures off: no read at all", async () => {
    live = "hidden";
    expect(await entries()).toHaveLength(3);
    expect(read).not.toHaveBeenCalled();
  });
});
