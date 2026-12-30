import { DAY_CHECKS } from "@/lib/journal/dayChecks";

// A file's check-ins, where a day can have several (the app's rules, import_controller.dart; the shared cases are
// content/contracts/day-check-ins.json's "imports"). Adding only: what the account has on a day is never changed.

// One check-in of a day: a row of Daylio's file, or one of our export's check_ins cell. dup: the n-th copy of the same mood
// at the same time (n ≥ 1), so each copy keeps its own id. order: its place in the day.
// wholeDay: the one check-in another file has for its day. dayMood: out of our export's cell, the day's own mood in that file.
export type ImportCheck = { date: string; time: string | null; mood: number; tags: string[]; order: number; dup: number; wholeDay?: true; dayMood?: number };

// What the account has on a day. own: a day from before it could have several has its one check-in under the day's own id.
export type CheckThere = { id: string; time: string | null; mood: number; own: boolean };

const clock = (time: string | null) => time?.slice(0, 5) ?? null;

// The day's one check-in as the server makes it when the first one is added: its id, its mood, and its time by the person's
// clock, if it was made on that day.
export function ownCheck(row: { id: string; local_date: string; mood: number; created_at: string }, timeZone: string): CheckThere {
  const at = new Date(row.created_at);
  const parts = (zone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((p) => [p.type, p.value]),
    );
  let time: string | null = null;
  if (!Number.isNaN(at.getTime())) {
    let p: Record<string, string>;
    try {
      p = parts(timeZone);
    } catch {
      p = parts("UTC");
    }
    if (`${p.year}-${p.month}-${p.day}` === row.local_date) time = `${p.hour}:${p.minute}`;
  }
  return { id: row.id, time, mood: row.mood, own: true };
}

// What of a day's check-ins in the file (in the day's order) is still to add. Nothing is ever added twice: not one with its
// id, not one with the same time and mood (our own export read again), and not the day's latest row where an import from
// before took only that one. A day holds 24, those there counted: the file's last ones are taken.
//
// kept: the account's day stays as it is (M5): the file has one check-in for the whole day and the account has the day
// already, or an import from before took our export's day as one, with its average. That average can't be told from a real
// check-in, so it isn't taken away, and with the single ones beside it it would count as one that never was.
export function checksToAdd<T extends ImportCheck & { id: string }>(file: readonly T[], there: readonly CheckThere[]): { add: T[]; tooMany: number; kept: boolean } {
  if (there.length > 0 && file.some((c) => c.wholeDay)) return { add: [], tooMany: 0, kept: true };
  const ids = new Set(file.map((c) => c.id));
  const known = new Set(there.map((c) => c.id.toLowerCase()));
  // Those of the account that aren't this file's: each stands for one row.
  const others = there.filter((c) => !ids.has(c.id.toLowerCase()));
  const rest = file.filter((c) => {
    if (known.has(c.id)) return false;
    const n = others.findIndex((o) => o.mood === c.mood && clock(o.time) === clock(c.time));
    if (n < 0) return true;
    others.splice(n, 1);
    return false;
  });
  // A day from before has its own id for its one check-in.
  const last = rest.at(-1);
  if (last && last === file.at(-1) && others.some((o) => o.own && o.mood === last.mood)) rest.pop();
  const only = there.length === 1 ? there[0] : null;
  if (only?.own && file.length > 0 && rest.length === file.length && only.mood === file[0].dayMood) return { add: [], tooMany: 0, kept: true };
  const over = Math.max(0, rest.length - Math.max(0, DAY_CHECKS - there.length));
  return { add: rest.slice(over), tooMany: over, kept: false };
}
