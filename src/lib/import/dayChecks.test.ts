// @vitest-environment node
import { describe, expect, it } from "vitest";
import contract from "../../../content/contracts/day-check-ins.json";
import { DAY_CHECKS, readCheckCells } from "@/lib/journal/dayChecks";
import { checksToAdd, ownCheck, type CheckThere } from "./dayChecks";
import { planImport } from "./journalImport";
import { importCheckId } from "./uuidv5";

// A file's check-ins, each on its own, and which of them a day still takes: the app's cases (its
// import_day_checks_test.dart and the shared content/contracts/day-check-ins.json).
const UID = "00000000-0000-4000-8000-000000000001";
const DATE = "2026-10-01";
const read = async (csv: string) => {
  const r = planImport(csv, "2026-10-21", { tags: true });
  if (r.status !== "ok") throw new Error("the file was not read");
  return Promise.all(r.checks.map(async (c) => ({ ...c, id: await importCheckId(UID, c) })));
};
type Check = Awaited<ReturnType<typeof read>>[number];
const short = (c: { time: string | null; mood: number; tags: string[] }) => `${c.time ?? "-"} ${c.mood}${c.tags.length ? ` ${c.tags.join("+")}` : ""}`;
const there = (checks: Check[]): CheckThere[] => checks.map((c) => ({ id: c.id, time: c.time && `${c.time}:00`, mood: c.mood, own: false }));
const own = (id: string, mood: number, time: string | null = null): CheckThere => ({ id, mood, time, own: id === "day" });
const ours = (cell: string, mood = 3) => `date,mood,tags,check_ins\n${DATE},${mood},Work | Walk,${cell}`;
const FILE = ours("08:10 2 Work | 13:05 3 | 21:40 4 Walk");

describe("the check-ins of a file", () => {
  it("our export's cell: every one, in its order, with its own tags", async () => {
    expect((await read(FILE)).map(short)).toEqual(["08:10 2 Work", "13:05 3", "21:40 4 Walk"]);
  });

  it("the same mood at the same time twice: two, with two ids, the same ones whenever the file is read", async () => {
    const [a, b] = await read(ours("08:10 4 | 08:10 4"));
    expect([a.dup, b.dup]).toEqual([0, 1]);
    expect(a.id).not.toBe(b.id);
    expect((await read(ours("08:10 4 | 08:10 4"))).map((c) => c.id)).toEqual([a.id, b.id]);
  });

  it("the ids are the app's (importCheckId in its import_ids.dart; worked out beside it)", async () => {
    expect(await importCheckId(UID, { date: DATE, time: "08:10", mood: 2 })).toBe("46d42a47-632f-5c4f-a119-c320bd119843");
    expect(await importCheckId(UID, { date: DATE, time: null, mood: 2, dup: 1 })).toBe("67056cbb-b44a-5d16-9630-eae40db2403b");
  });

  it("Daylio: every row with a mood, in the day's order, with its own activities", async () => {
    const rows = ["21:40,good,Walk,,", "08:10,bad,Work | Family,,slept badly", "13:05,meh,,,", "15:00,,Read,,only a note"];
    const checks = await read(["full_date,date,weekday,time,mood,activities,note_title,note", ...rows.map((r) => `${DATE},Oct 1,Thursday,${r}`)].join("\n"));
    expect(checks.map(short)).toEqual(["08:10 2 Work+Family", "13:05 3", "21:40 4 Walk"]);
    expect(checks.some((c) => c.wholeDay)).toBe(false);
  });

  it("any other file: the day's last row with a mood, for the whole day", async () => {
    const checks = await read(`date,mood,note\n${DATE},2,a\n${DATE},4,b\n${DATE},,c`);
    expect(checks.map(short)).toEqual(["- 4"]);
    expect(checks[0].wholeDay).toBe(true);
  });

  it.each(["08:10 good", "08:10 2 | x", "25:00 3", "08:10 6", "2"])("a cell somebody changed (%s): the day's mood, once", async (cell) => {
    expect(readCheckCells(cell)).toEqual([]);
    const checks = await read(`date,mood,check_ins\n${DATE},3,${cell}`);
    expect(checks.map(short)).toEqual(["- 3"]);
    expect(checks[0].wholeDay).toBe(true);
  });
});

describe("which of them a day still takes", () => {
  const add = (file: Check[], day: CheckThere[]) => {
    const r = checksToAdd(file, day);
    return [r.add.map(short), r.tooMany, r.kept];
  };

  it("an empty day all; the file again none; stopped half way the rest", async () => {
    const file = await read(FILE);
    expect(add(file, [])).toEqual([file.map(short), 0, false]);
    expect(add(file, there(file))).toEqual([[], 0, false]);
    expect(add(file, there(file.slice(0, 1)))).toEqual([["13:05 3", "21:40 4 Walk"], 0, false]);
  });

  it("the person's own stay and the file's come too; one with the same time and mood stands for one row only", async () => {
    const file = await read(FILE);
    expect(add(file, [own("a", 5, "07:00:00")])).toEqual([file.map(short), 0, false]);
    expect(add(await read(ours("08:10 2 | 08:10 2")), [own("a", 2, "08:10:00")])[0]).toHaveLength(1);
  });

  it("a day an earlier import made from the last row: the others come", async () => {
    expect(add(await read(FILE), [own("day", 4)])).toEqual([["08:10 2 Work", "13:05 3"], 0, false]);
  });

  it("a file with one mood for the day leaves a day that has one", async () => {
    const whole = await read(`date,mood\n${DATE},4`);
    expect(add(whole, [own("day", 2)])).toEqual([[], 0, true]);
    expect(add(whole, [])[0]).toHaveLength(1);
  });

  it.each(contract.imports)("the contract: $name", async (c) => {
    const file = await read(c.csv);
    const day = (c.there as { own?: boolean; row?: number; time: string | null; mood: number }[]).map((t) => ({ ...own(t.own ? "day" : file[t.row!].id, t.mood, t.time), own: t.own === true }));
    expect(add(file, day)).toEqual([c.add, 0, c.stays]);
  });

  it("24 on a day, those there counted: the file's last ones, and how many stayed out; a full day none", async () => {
    const long = await read(ours(Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:30 3`).join(" | "), 5));
    expect(checksToAdd(long, []).add).toHaveLength(24);
    const some = checksToAdd(long, ["00:01", "00:02", "00:03"].map((t, i) => own(`x${i}`, 5, t)));
    expect([some.tooMany, some.add.length, some.add[0].time, some.add.at(-1)!.time]).toEqual([3, 21, "03:30", "23:30"]);
    const full = Array.from({ length: DAY_CHECKS + 2 }, (_, i) => own(`x${i}`, 5, "00:01"));
    expect(add(await read(FILE), full)).toEqual([[], 3, false]);
  });
});

describe("a day from before it could have several", () => {
  const row = (created_at: string) => ({ id: "day", local_date: DATE, mood: 3, created_at });
  it("its time by the person's clock, if it was made on that day; an unknown zone is UTC", () => {
    expect(ownCheck(row("2026-10-01T06:05:59Z"), "Europe/Paris")).toEqual({ id: "day", time: "08:05", mood: 3, own: true });
    expect(ownCheck(row("2026-09-30T22:00:00Z"), "Europe/Paris").time).toBe("00:00");
    expect(ownCheck(row("2026-10-02T06:05:00Z"), "Europe/Paris").time).toBeNull();
    expect(ownCheck(row("2026-10-01T06:05:00Z"), "Not/AZone").time).toBe("06:05");
  });
});
