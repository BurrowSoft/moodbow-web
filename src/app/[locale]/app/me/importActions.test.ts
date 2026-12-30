// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// The import batches (1.1 K): what's already there is read first and left
// alone (never overwriting); every row is checked again on the server.
const rpc = vi.fn();
let existingDays: string[] = [];
let existingIds: string[] = [];
let readError: unknown = null;
// The session's state (coverage pass): signed in with a profile, signed
// out, no profile, or no Supabase client at all.
let user: { id: string } | null = { id: "u1" };
let me: { today: string; profile?: { time_zone: string } } | null = { today: "2026-10-20" };
// The account's days and single check-ins, for importDayChecks.
let dayRows: { id: string; local_date: string; mood: number; created_at: string }[] = [];
let checkRows: { id: string; local_date: string; day_time: string | null; mood: number }[] = [];
let pages = 0;
let noClient = false;
const client = {
  auth: { getUser: async () => ({ data: { user } }) },
  rpc: (...a: unknown[]) => rpc(...a),
  from: (table: string) => ({
    select: (columns: string) => ({
      in: (_: string, wanted: string[]) =>
        table === "day_check_ins"
          ? {
              order: () => ({
                range: async (from: number, to: number) => {
                  pages++;
                  return readError ? { data: null, error: readError } : { data: checkRows.filter((r) => wanted.includes(r.local_date)).slice(from, to + 1), error: null };
                },
              }),
            }
          : columns.includes("created_at")
            ? Promise.resolve({ data: dayRows.filter((r) => wanted.includes(r.local_date)), error: null })
            : old(table),
    }),
  }),
};
const old = async (table: string) =>
        readError
          ? { data: null, error: readError }
          : { data: table === "check_ins" ? existingDays.map((local_date) => ({ local_date })) : existingIds.map((id) => ({ id })), error: null };
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => (noClient ? null : client) }));
vi.mock("@/lib/journal/me", () => ({ getMe: async () => me }));
vi.mock("@/i18n/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); } }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
const { importCheckIns, importDayChecks, importEntries, severalCheckIns } = await import("./importActions");

const ID = (n: number) => `0b5f2c1e-7d3a-5e8b-9c41-2a6f8e1d3b${String(n).padStart(2, "0")}`;

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  existingDays = [];
  existingIds = [];
  readError = null;
  user = { id: "u1" };
  me = { today: "2026-10-20" };
  noClient = false;
  dayRows = [];
  checkRows = [];
  pages = 0;
});

describe("importCheckIns", () => {
  it("writes only the days without a check-in; ours are kept (skipped)", async () => {
    existingDays = ["2026-10-02"];
    const r = await importCheckIns([
      { date: "2026-10-01", mood: 4 },
      { date: "2026-10-02", mood: 1 },
    ]);
    expect(r).toEqual({ status: "ok", written: ["2026-10-01"], skipped: 1 });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("upsert_check_in", expect.objectContaining({ p_date: "2026-10-01", p_mood: 4, p_expected_updated_at: null }));
  });

  it("insert-only (migration 012): a day another device saved after the read is skipped, never overwritten", async () => {
    rpc.mockImplementation(async (_name: string, args: { p_date: string }) => (args.p_date === "2026-10-02" ? { data: null, error: { message: "check_in_exists" } } : { data: {}, error: null }));
    const r = await importCheckIns([
      { date: "2026-10-01", mood: 4 },
      { date: "2026-10-02", mood: 1 },
    ]);
    expect(r).toEqual({ status: "ok", written: ["2026-10-01"], skipped: 1 });
    for (const call of rpc.mock.calls) expect(call[1]).toMatchObject({ p_insert_only: true });
  });

  it("rejects the whole batch for any bad row: a future day, a mood out of range, too many rows", async () => {
    expect(await importCheckIns([{ date: "2026-10-21", mood: 3 }])).toEqual({ status: "error" });
    expect(await importCheckIns([{ date: "2026-10-01", mood: 6 }])).toEqual({ status: "error" });
    expect(await importCheckIns(Array.from({ length: 101 }, () => ({ date: "2026-10-01", mood: 3 })))).toEqual({ status: "error" });
    expect(await importCheckIns([])).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a failed read writes nothing", async () => {
    readError = { message: "x" };
    expect(await importCheckIns([{ date: "2026-10-01", mood: 3 }])).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("importEntries", () => {
  it("saves only the ids not already there, in the order given, as new entries (a re-import writes 0)", async () => {
    existingIds = [ID(2)];
    const r = await importEntries([
      { id: ID(1), date: "2026-10-01", body: "First" },
      { id: ID(2), date: "2026-10-01", body: "Second" },
      { id: ID(3), date: "2026-10-02", body: "Third" },
    ]);
    expect(r).toEqual({ status: "ok", written: [ID(1), ID(3)], skipped: 1 });
    expect(rpc.mock.calls.map((c) => (c[1] as { p_id: string }).p_id)).toEqual([ID(1), ID(3)]);
    expect(rpc).toHaveBeenCalledWith("save_entry", expect.objectContaining({ p_body: "First", p_is_moment: false, p_expected_updated_at: null }));

    rpc.mockClear();
    existingIds = [ID(1), ID(2), ID(3)];
    expect(await importEntries([{ id: ID(1), date: "2026-10-01", body: "First" }])).toEqual({ status: "ok", written: [], skipped: 1 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a bad id, an empty or too-long body, or a future day", async () => {
    expect(await importEntries([{ id: "nope", date: "2026-10-01", body: "x" }])).toEqual({ status: "error" });
    expect(await importEntries([{ id: ID(1), date: "2026-10-01", body: "  " }])).toEqual({ status: "error" });
    expect(await importEntries([{ id: ID(1), date: "2026-10-01", body: "x".repeat(20001) }])).toEqual({ status: "error" });
    expect(await importEntries([{ id: ID(1), date: "2026-10-21", body: "x" }])).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a write that fails stops the batch with an error", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await importEntries([{ id: ID(1), date: "2026-10-01", body: "x" }])).toEqual({ status: "error" });
  });
});

describe("our own CSV export's values (1.1 P)", () => {
  it("a check-in's other values go to upsert_check_in, checked by the check-in's rules", async () => {
    await importCheckIns([{ date: "2026-10-01", mood: 4, sleep_hours: 7.5, sleep_quality: "good", exercise_minutes: 30, stress: 2 }]);
    expect(rpc).toHaveBeenCalledWith("upsert_check_in", expect.objectContaining({ p_sleep_hours: 7.5, p_sleep_quality: "good", p_exercise_minutes: 30, p_stress: 2 }));
    for (const bad of [{ sleep_hours: 7.3 }, { sleep_quality: "meh" }, { exercise_minutes: 20 }, { stress: 6 }]) {
      expect(await importCheckIns([{ date: "2026-10-01", mood: 4, ...bad }])).toEqual({ status: "error" });
    }
  });

  it("an entry's moment goes to save_entry; none means false", async () => {
    await importEntries([{ id: ID(1), date: "2026-10-01", body: "A", isMoment: true }]);
    expect(rpc).toHaveBeenLastCalledWith("save_entry", expect.objectContaining({ p_is_moment: true }));
    await importEntries([{ id: ID(2), date: "2026-10-01", body: "B" }]);
    expect(rpc).toHaveBeenLastCalledWith("save_entry", expect.objectContaining({ p_is_moment: false }));
  });
});

// Coverage pass (UX): nothing is written on any of these.
describe("import batches: the session and the batch itself", () => {
  const day = [{ date: "2026-10-01", mood: 4 }];
  const note = [{ id: ID(1), date: "2026-10-01", body: "A walk" }];

  it("signed out: to sign-in (both kinds of batch), nothing read or written", async () => {
    user = null;
    await expect(importCheckIns(day)).rejects.toThrow("NEXT_REDIRECT");
    await expect(importEntries(note)).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("no Supabase client, or no profile: an error, nothing written", async () => {
    noClient = true;
    expect(await importCheckIns(day)).toEqual({ status: "error" });
    expect(await importEntries(note)).toEqual({ status: "error" });
    noClient = false;
    me = null;
    expect(await importCheckIns(day)).toEqual({ status: "error" });
    expect(await importEntries(note)).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an empty batch, or not a list at all: an error before anything is asked", async () => {
    for (const bad of [[], null, "rows", { date: "2026-10-01" }] as unknown[]) {
      expect(await importCheckIns(bad as never)).toEqual({ status: "error" });
      expect(await importEntries(bad as never)).toEqual({ status: "error" });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a check-in write that fails stops the batch with an error", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await importCheckIns([...day, { date: "2026-10-02", mood: 3 }])).toEqual({ status: "error" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("the entries read fails: nothing written", async () => {
    readError = { message: "x" };
    expect(await importEntries(note)).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("importDayChecks: a day's check-ins, one by one", () => {
  const D = "2026-10-01";
  const c = (time: string | null, mood: number, over: object = {}) => ({ date: D, time, mood, tags: [] as string[], order: 0, dup: 0, ...over });
  const three = () => [c("08:10", 2, { tags: ["Work"] }), c("13:05", 3, { order: 1 }), c("21:40", 5, { order: 2 })];
  const day = (over: object = {}) => ({ date: D, mood: 3, checks: three(), ...over });
  const added = () => rpc.mock.calls.filter((x) => x[0] === "check_in_add").map((x) => x[1] as Record<string, unknown>);

  it("all of them, in the day's order, the day's own values with the first only; ids made here", async () => {
    expect(await importDayChecks([day({ sleep_hours: 7.5, stress: 2 })])).toEqual({ status: "ok", written: [D], kept: [], tooMany: 0 });
    expect(added().map((a) => [a.p_date, a.p_day_time, a.p_mood, a.p_made_at])).toEqual([
      [D, "08:10", 2, "2026-10-01T08:10:00.000Z"],
      [D, "13:05", 3, "2026-10-01T13:05:00.001Z"],
      [D, "21:40", 5, "2026-10-01T21:40:00.002Z"],
    ]);
    expect(added()[0]).toMatchObject({ p_sleep_hours: 7.5, p_stress: 2, p_exercise_minutes: null });
    expect("p_sleep_hours" in added()[1]).toBe(false);
    expect(new Set(added().map((a) => a.p_id)).size).toBe(3);
  });

  it("call by call: a write that fails ends it, and the file again adds only the rest, also inside that day", async () => {
    rpc.mockImplementationOnce(async () => ({ data: {}, error: null })).mockImplementationOnce(async () => ({ data: null, error: { message: "boom" } }));
    expect(await importDayChecks([day()])).toEqual({ status: "error" });
    const first = added()[0];
    dayRows = [{ id: "row", local_date: D, mood: 2, created_at: "2026-10-20T09:00:00Z" }];
    checkRows = [{ id: first.p_id as string, local_date: D, day_time: "08:10:00", mood: 2 }];
    rpc.mockReset().mockResolvedValue({ data: {}, error: null });
    expect(await importDayChecks([day()])).toMatchObject({ status: "ok", written: [D] });
    expect(added().map((a) => a.p_day_time)).toEqual(["13:05", "21:40"]);
  });

  it("the day fills up meanwhile: the rest had no room, and the next day still comes", async () => {
    const next = { date: "2026-10-02", mood: 4, checks: [{ ...c(null, 4), date: "2026-10-02", wholeDay: true as const }] };
    rpc.mockImplementationOnce(async () => ({ data: {}, error: null })).mockImplementationOnce(async () => ({ data: null, error: { message: "check_ins_too_many" } }));
    expect(await importDayChecks([day(), next])).toEqual({ status: "ok", written: [D, "2026-10-02"], kept: [], tooMany: 2 });
    expect(added().at(-1)).toMatchObject({ p_date: "2026-10-02", p_day_time: null, p_mood: 4 });
  });

  it("a day from before with one check-in: its time by the person's clock says it's one of the file's", async () => {
    me = { today: "2026-10-20", profile: { time_zone: "Europe/Paris" } };
    dayRows = [{ id: "row", local_date: D, mood: 3, created_at: "2026-10-01T11:05:30Z" }];
    await importDayChecks([day()]);
    expect(added().map((a) => a.p_day_time)).toEqual(["08:10", "21:40"]);
  });

  it("a file with one mood for a day that is there: kept, nothing written", async () => {
    dayRows = [{ id: "row", local_date: D, mood: 1, created_at: "2026-10-01T11:05:30Z" }];
    expect(await importDayChecks([day({ checks: [c(null, 3, { wholeDay: true })] })])).toEqual({ status: "ok", written: [], kept: [D], tooMany: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("what is there is read past the server's 1,000 rows", async () => {
    const dates = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10));
    checkRows = dates.flatMap((local_date) => Array.from({ length: 24 }, (_, h) => ({ id: `${local_date}-${h}`, local_date, day_time: `${String(h).padStart(2, "0")}:00:00`, mood: 3 })));
    const days = dates.map((date) => ({ date, mood: 3, checks: [{ ...c("09:15", 5), date }] }));
    expect(await importDayChecks(days)).toEqual({ status: "ok", written: [], kept: [], tooMany: 60 });
    expect(pages).toBe(2);
  });

  it("a bad row, a day twice, a check-in of another day or a day without any: refused whole, nothing read or written", async () => {
    const bad = [
      [day({ date: "2026-10-21", checks: [{ ...c("08:10", 2), date: "2026-10-21" }] })],
      [day({ checks: [] })],
      [day({ checks: [c("24:00", 2)] })],
      [day({ checks: [c("08:10", 6)] })],
      [day({ checks: [c("08:10", 2, { tags: ["x".repeat(33)] })] })],
      [day({ checks: [{ ...c("08:10", 2), date: "2026-10-02" }] })],
      [day(), day()],
      [],
    ];
    for (const days of bad) expect(await importDayChecks(days as never)).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
    expect(pages).toBe(0);
  });

  it("a failed read writes nothing; signed out goes to sign-in", async () => {
    readError = { message: "x" };
    expect(await importDayChecks([day()])).toEqual({ status: "error" });
    user = null;
    await expect(importDayChecks([day()])).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("severalCheckIns: only the server's true is on; a failed question is never 'off'", async () => {
    for (const [answer, on] of [
      [{ data: { many_checkins: true }, error: null }, true],
      [{ data: { many_checkins: "true" }, error: null }, false],
      [{ data: { many_checkins: false }, error: null }, false],
      [{ data: { min_version: "3.0.0" }, error: null }, false],
      [{ data: null, error: null }, false],
      [{ data: { many_checkins: true }, error: { message: "x" } }, "error"],
      [{ data: null, error: { message: "x" } }, "error"],
    ] as const) {
      rpc.mockResolvedValueOnce(answer);
      expect(await severalCheckIns()).toBe(on);
    }
    expect(rpc).toHaveBeenCalledWith("get_app_config", { p_platform: "android" });
    noClient = true;
    expect(await severalCheckIns()).toBe("error");
  });
});
