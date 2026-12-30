// A day's check-ins, where a day has several, as our spreadsheet keeps them: all in one cell, in the day's order
// ("08:10 2 Work; Family | 13:05 3 | - 4 Walk"; "-": without a time). In an activity a "|" is written "/", as in the
// tags column, and a ";" is written ",". The app writes and reads the same cell (export-csv.json, checkCases).
export type DayCheckCell = { time: string | null; mood: 1 | 2 | 3 | 4 | 5; tags: string[] };

// The most a day takes, as in the app.
export const DAY_CHECKS = 24;

const inCell = (tag: string) => tag.replaceAll("|", "/").replaceAll(";", ",");

export const checkCells = (checks: readonly { time: string | null; mood: number; tags: readonly string[] }[]): string =>
  checks.map((c) => [c.time ?? "-", String(c.mood), ...(c.tags.length ? [c.tags.map(inCell).join("; ")] : [])].join(" ")).join(" | ");

const CELL = /^(-|[0-2]\d:[0-5]\d) ([1-5])(?: (.+))?$/;

// The way back. A cell that isn't one of ours as a whole gives none.
export function readCheckCells(cell: string): DayCheckCell[] {
  if (!cell.trim()) return [];
  const out: DayCheckCell[] = [];
  for (const part of cell.split("|")) {
    const m = part.trim().match(CELL);
    if (!m || (m[1] !== "-" && Number(m[1].slice(0, 2)) > 23)) return [];
    out.push({ time: m[1] === "-" ? null : m[1], mood: Number(m[2]) as DayCheckCell["mood"], tags: (m[3] ?? "").split(";").map((t) => t.trim()).filter(Boolean) });
  }
  return out;
}

// Which of a day's tags (as the import reads them) one check-in of the cell has: in the cell a ";" is ",".
export const tagsOfCell = (dayTags: readonly string[], cell: DayCheckCell): string[] => dayTags.filter((t) => cell.tags.includes(inCell(t)));
