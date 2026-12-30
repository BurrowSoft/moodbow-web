import { blocksOf, oneLineEnd, type MarkedPiece } from "@/lib/journal/textMarks";

const words = (pieces: MarkedPiece[]) =>
  pieces.map(({ text, bold, italic }, i) => {
    const inner = italic ? <em key={i}>{text}</em> : text;
    return bold ? (
      <strong key={i} className="font-semibold">
        {inner}
      </strong>
    ) : (
      inner
    );
  });

// A dash stays in the text, unseen, under a drawn dot: a copied list has its dashes, a click finds its place.
const begin = (opening: string) => (opening === "- " ? <span className="opacity-0">{opening}</span> : opening);
const dot = "relative inline-block before:absolute before:start-0 before:content-['•']";
// How far a list line's words stand in: the dot, or as many digits as its number has.
const inset = (opening: string) => (opening === "- " ? "1.1em" : `calc(${opening.length - 2}ch + 0.75em)`);

// An entry's text as people read it (never while they write it): bold, italics and lists instead of
// their marks. For an element that keeps line breaks (whitespace-pre-wrap or -line). A list line goes on
// under its first word, and may run over a page's end on paper. All the text in here together is the
// text without marks: EntryScreen counts on that. Spans, so it can stand in a <p>.
export function EntryText({ text: saved }: { text: string }) {
  const text = oneLineEnd(saved);
  const blocks = blocksOf(text);
  if (!blocks) return text;
  return blocks.map(({ opening, pieces }, i) =>
    opening ? (
      <span key={i} data-testid="entry-list-line" className="block" style={{ paddingInlineStart: inset(opening), textIndent: `calc(-1 * ${inset(opening)})` }}>
        <span className={opening === "- " ? dot : "inline-block"} style={{ minWidth: inset(opening), textIndent: 0 }}>
          {begin(opening)}
        </span>
        {words(pieces)}
      </span>
    ) : (
      <span key={i} className="block">
        {words(pieces)}
      </span>
    ),
  );
}
