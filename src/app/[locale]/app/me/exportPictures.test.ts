// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PICTURES } from "@/lib/journal/pictures";

// exportPictureUrls against a table of made-up rows, answering as PostgREST does.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
type Row = { id: string; entry_id: string; path: string };
let rows: Row[] = [];
let noLink: string | null = null;
let failing = false;
const signed: string[][] = [];
const table = () => {
  const asked = { after: "", order: "" };
  const query = {
    gt: (_column: string, value: string) => ((asked.after = value), query),
    order: (column: string) => ((asked.order = column), query),
    limit: async (n: number) => {
      expect(asked.order).toBe("id");
      if (failing) return { data: null, error: { message: "boom" } };
      return { data: rows.filter((r) => r.id > asked.after).slice(0, n), error: null };
    },
  };
  return { select: () => query };
};
const client = {
  from: (name: string) => (expect(name).toBe("entry_pictures"), table()),
  storage: {
    from: () => ({
      createSignedUrls: async (paths: string[], seconds: number) => {
        expect(seconds).toBe(300);
        signed.push(paths);
        return { data: paths.map((path) => ({ path, signedUrl: path === noLink ? "" : `https://signed.example/${path}` })), error: null };
      },
    }),
  },
};
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => client }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
const { exportPictureUrls } = await import("./actions");

const some = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(i + 1), entry_id: `e${i % 9}`, path: `u/${i + 1}.jpg` }));

beforeEach(() => {
  rows = [];
  noLink = null;
  failing = false;
  signed.length = 0;
});

describe("exportPictureUrls: the export's pictures, a batch at a time", () => {
  it("every picture once, beyond 1,000 of them, and links for one batch at a time", async () => {
    rows = some(1003);
    const got: string[] = [];
    let after: string | null = null;
    do {
      const batch: Awaited<ReturnType<typeof exportPictureUrls>> = await exportPictureUrls(after);
      if (batch.status !== "ok") throw new Error("a batch failed");
      got.push(...batch.pictures.map((p) => p.id));
      after = batch.next;
    } while (after !== null);
    expect(got).toEqual(rows.map((r) => r.id));
    expect(Math.max(...signed.map((paths) => paths.length))).toBe(PICTURES.exportBatch);
  });

  it("one removed between two batches: none of the others is left out or there twice", async () => {
    rows = some(PICTURES.exportBatch + 2);
    const first = await exportPictureUrls(null);
    rows = rows.slice(1);
    const second = await exportPictureUrls(first.status === "ok" ? first.next : null);
    expect(second.status === "ok" && second.pictures.map((p) => p.id)).toEqual([id(PICTURES.exportBatch + 1), id(PICTURES.exportBatch + 2)]);
    expect(second.status === "ok" && second.next).toBeNull();
  });

  it("just as many as a batch holds: the empty one after it is the end", async () => {
    rows = some(PICTURES.exportBatch);
    const first = await exportPictureUrls(null);
    expect(first.status === "ok" && first.next).toBe(id(PICTURES.exportBatch));
    expect(await exportPictureUrls(id(PICTURES.exportBatch))).toEqual({ status: "ok", pictures: [], next: null });
  });

  it("a failed read, a picture without a link, or an id that is none: an error, never some of them", async () => {
    rows = some(3);
    noLink = "u/2.jpg";
    expect(await exportPictureUrls(null)).toEqual({ status: "error" });
    noLink = null;
    failing = true;
    expect(await exportPictureUrls(null)).toEqual({ status: "error" });
    failing = false;
    expect(await exportPictureUrls("x,id.gt.0")).toEqual({ status: "error" });
    expect(signed).toHaveLength(1);
  });
});
