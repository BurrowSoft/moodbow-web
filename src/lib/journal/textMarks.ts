// The light marks in an entry's text: **bold**, *italic*, and lines that begin with "- " or "1. ".
// They are saved in the text itself. Entries only: letters, names and the chat have none. The rules and
// their cases are content/contracts/text-marks.json (the app and the server read the same file); the
// web only reads marks, so its writing cases don't run here.

export type MarkedPiece = { text: string; bold: boolean; italic: boolean };
export type MarkedLine = {
  kind: "text" | "bullet" | "number";
  // What a list line begins with, "- " or its number as it was typed; else "".
  opening: string;
  pieces: MarkedPiece[];
};

// The contract's "letter": writing that puts spaces between words, in order, all below U+FFFF.
export const MARK_LETTERS: readonly (readonly [number, number])[] = [
  [0x0030, 0x0039], [0x0041, 0x005a], [0x0061, 0x007a], [0x00aa, 0x00aa], [0x00b5, 0x00b5], [0x00ba, 0x00ba], [0x00c0, 0x00d6],
  [0x00d8, 0x00f6], [0x00f8, 0x02af], [0x0300, 0x037d], [0x037f, 0x0386], [0x0388, 0x052f], [0x0531, 0x0556], [0x0561, 0x0587],
  [0x0591, 0x05bd], [0x05d0, 0x05ea], [0x0610, 0x061a], [0x0620, 0x0669], [0x066e, 0x06d3], [0x06d5, 0x06ff], [0x0900, 0x0963],
  [0x0966, 0x0df3], [0x10a0, 0x10fa], [0x10fc, 0x11ff], [0x1e00, 0x1fbc], [0x1fc2, 0x1ffc], [0x3131, 0x318e], [0xac00, 0xd7a3],
];
const isLetter = (unit: number) => MARK_LETTERS.some(([first, last]) => unit >= first && unit <= last);
const isDigit = (unit: number) => (unit >= 0x30 && unit <= 0x39) || (unit >= 0x0e50 && unit <= 0x0e59);
// Also what is before a line's first character and after its last (NaN).
const SPACES = [0x09, 0x0d, 0x20, 0xa0, 0x202f, 0x205f, 0x3000];
const isSpace = (unit: number) => Number.isNaN(unit) || SPACES.includes(unit) || (unit >= 0x2000 && unit <= 0x200a);

function isBlank(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!isSpace(s.charCodeAt(i))) return false;
  return true;
}

// Stars that stand together, and which marks they end and begin.
type Run = { at: number; length: number; closesBold: boolean; closesItalic: boolean; opensBold: boolean; opensItalic: boolean };

function runsOf(s: string): Run[] {
  const runs = Array.from(s.matchAll(/\*+/g), (m): Run => ({ at: m.index, length: m[0].length, closesBold: false, closesItalic: false, opensBold: false, opensItalic: false }));
  let bold: Run | null = null;
  let italic: Run | null = null;
  for (const run of runs) {
    if (run.length > 3) continue;
    const before = s.charCodeAt(run.at - 1);
    const after = s.charCodeAt(run.at + run.length);
    if (isLetter(before) && isLetter(after)) continue;
    if (run.length === 1 && isDigit(before) && isDigit(after)) continue;
    const canClose = !isSpace(before);
    const canOpen = !isSpace(after);
    if (run.length > 1) {
      if (bold && canClose) {
        bold.opensBold = run.closesBold = true;
        bold = null;
      } else if (canOpen) bold = run;
    }
    if (run.length !== 2) {
      if (italic && canClose) {
        italic.opensItalic = run.closesItalic = true;
        italic = null;
      } else if (canOpen) italic = run;
    }
  }
  return runs;
}

function readWords(s: string): MarkedPiece[] {
  const pieces: MarkedPiece[] = [];
  let bold = false;
  let italic = false;
  const add = (text: string) => {
    if (!text) return;
    const last = pieces.at(-1);
    if (last && last.bold === bold && last.italic === italic) last.text += text;
    else pieces.push({ text, bold, italic });
  };
  let at = 0;
  for (const run of runsOf(s)) {
    add(s.slice(at, run.at));
    if (run.closesBold) bold = false;
    if (run.closesItalic) italic = false;
    // Its stars that are no mark stand after what it ends and before what it begins.
    const marks = (run.closesBold ? 2 : 0) + (run.closesItalic ? 1 : 0) + (run.opensBold ? 2 : 0) + (run.opensItalic ? 1 : 0);
    add("*".repeat(run.length - marks));
    if (run.opensBold) bold = true;
    if (run.opensItalic) italic = true;
    at = run.at + run.length;
  }
  add(s.slice(at));
  return pieces;
}

function readLine(line: string): MarkedLine {
  const opening = /^(?:- |[0-9]{1,3}\. )/.exec(line)?.[0] ?? "";
  // With only spaces after it, it's no list.
  if (!opening || isBlank(line.slice(opening.length))) return { kind: "text", opening: "", pieces: readWords(line) };
  return { kind: opening === "- " ? "bullet" : "number", opening, pieces: readWords(line.slice(opening.length)) };
}

// Whatever its line ends were saved as, each is one letter: every line is found, and a place in the
// text is the same place in the editor's box.
export const oneLineEnd = (saved: string): string => saved.replace(/\r\n?/g, "\n");

export const readMarks = (saved: string): MarkedLine[] => saved.split("\n").map(readLine);

export const wordsOf = (line: MarkedLine): string => line.pieces.map((p) => p.text).join("");
const plainLine = (line: MarkedLine) => line.opening + wordsOf(line);

// The text without its marks: for a search, a first line and a word check. Lists keep their dash or number.
export const withoutMarks = (saved: string): string => (saved.includes("*") ? readMarks(saved).map(plainLine).join("\n") : saved);

const isHeading = (line: MarkedLine) => line.kind === "text" && !isBlank(wordsOf(line)) && line.pieces.every((p) => p.bold || isBlank(p.text));

// The text for a short preview: without marks, and without a heading that has nothing under it before
// the next one. Cut it only after this.
export function previewOfMarks(saved: string): string {
  if (!saved.includes("*")) return saved;
  const lines = readMarks(saved);
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (isHeading(lines[i])) {
      let next = i + 1;
      while (next < lines.length && isBlank(plainLine(lines[next]))) next++;
      if (next < lines.length && isHeading(lines[next])) {
        i = next - 1;
        continue;
      }
    }
    kept.push(plainLine(lines[i]));
  }
  return kept.join("\n");
}

export const hasMarks = (saved: string): boolean => saved.includes("*") && withoutMarks(saved) !== saved;

const markOf = (piece: MarkedPiece) => `${piece.bold}${piece.italic}`;
const isPlain = (line: MarkedLine) => line.kind === "text" && line.pieces.every((p) => !p.bold && !p.italic);

// How an entry is drawn: its ordinary lines in one block as long as no list line comes between them,
// each list line in its own. Every block but the last ends with its line break, so all blocks together
// are withoutMarks(saved), letter by letter. Null: nothing to draw, the text is shown as it is.
export type MarkedBlock = { opening: string; pieces: MarkedPiece[] };
export function blocksOf(saved: string): MarkedBlock[] | null {
  const lines = readMarks(saved);
  if (lines.every(isPlain)) return null;
  const blocks: MarkedBlock[] = [];
  lines.forEach((line, i) => {
    const pieces = line.pieces.map((p) => ({ ...p }));
    if (i < lines.length - 1) pieces.push({ text: "\n", bold: false, italic: false });
    const last = blocks.at(-1);
    if (line.kind === "text" && last && !last.opening) last.pieces.push(...pieces);
    else blocks.push({ opening: line.opening, pieces });
  });
  for (const block of blocks) {
    block.pieces = block.pieces.reduce<MarkedPiece[]>((all, p) => {
      const last = all.at(-1);
      if (last && markOf(last) === markOf(p)) last.text += p.text;
      else all.push(p);
      return all;
    }, []);
  }
  return blocks;
}

// A place in withoutMarks(saved), as a place in the saved text: a click in the drawn text opens the
// editor there, and the editor shows the marks.
export function placeInSaved(saved: string, at: number): number {
  let left = at;
  let start = 0;
  for (const line of saved.split("\n")) {
    // From where to where the line holds marks, in order.
    const marks = runsOf(line).flatMap((run) => {
      const ends = (run.closesBold ? 2 : 0) + (run.closesItalic ? 1 : 0);
      const begins = (run.opensBold ? 2 : 0) + (run.opensItalic ? 1 : 0);
      return [
        [run.at, run.at + ends],
        [run.at + run.length - begins, run.at + run.length],
      ].filter(([from, to]) => to > from);
    });
    let place = 0;
    for (const [from, to] of marks) {
      if (place + left < from) break;
      left -= from - place;
      place = to;
    }
    if (place + left <= line.length) return start + place + left;
    left -= line.length - place + 1;
    start += line.length + 1;
  }
  return saved.length;
}
