import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { withoutMarks } from "@/lib/journal/textMarks";
import { EntryText } from "./EntryText";

afterEach(cleanup);

const shown = (text: string) => render(<p><EntryText text={text} /></p>).container.querySelector("p")!;

describe("EntryText", () => {
  it("shows a text without marks as it always did: one piece of text, no elements", () => {
    const p = shown("A quiet day.\n\n5 * 3 * 2 and a_b\n");
    expect(p.childElementCount).toBe(0);
    expect(p.textContent).toBe("A quiet day.\n\n5 * 3 * 2 and a_b\n");
  });

  it("draws bold and italics as words of their own, without a star", () => {
    const p = shown("It was **very** good, *really*, ***so*** good");
    expect([...p.querySelectorAll("strong")].map((e) => e.textContent)).toEqual(["very", "so"]);
    expect([...p.querySelectorAll("em")].map((e) => e.textContent)).toEqual(["really", "so"]);
    expect(p.textContent).toBe("It was very good, really, so good");
  });

  it("draws each list line in a line of its own, with a dot or its number as typed", () => {
    const p = shown("Shop:\n- **milk**\n- bread\n\n7. first\n12. second\nbye");
    const lines = [...p.querySelectorAll("[data-testid=entry-list-line]")];
    expect(lines.map((l) => l.textContent)).toEqual(["- milk\n", "- bread\n", "7. first\n", "12. second\n"]);
    // The dot is drawn over a dash nobody sees; a number is only text.
    expect(lines.map((l) => l.firstElementChild!.className.includes("before:content-['•']"))).toEqual([true, true, false, false]);
    expect(lines.map((l) => l.querySelector(".opacity-0")?.textContent)).toEqual(["- ", "- ", undefined, undefined]);
    // What it begins with has as much room as the words stand in: they go on under the first one.
    for (const line of lines as HTMLElement[]) {
      expect(line.className).toBe("block");
      expect((line.firstElementChild as HTMLElement).style.minWidth).toBe(line.style.paddingInlineStart);
      expect(line.style.textIndent).toContain("-1");
    }
    expect((lines[3] as HTMLElement).style.paddingInlineStart).toContain("2ch");
  });

  it("holds the text without its marks, letter by letter: a click finds its place, and a copied list keeps its dashes", () => {
    const text = "**A**\n- *b* c\n10. d\n\n\n- e";
    expect(shown(text).textContent).toBe(withoutMarks(text));
  });

  it("finds its lines whatever their ends were saved as", () => {
    const p = shown("Shop\r- *milk*\r\n- bread\r\nbye");
    expect([...p.querySelectorAll("[data-testid=entry-list-line]")].map((l) => l.textContent)).toEqual(["- milk\n", "- bread\n"]);
    expect(p.textContent).toBe("Shop\n- milk\n- bread\nbye");
    expect(shown("one\rtwo").textContent).toBe("one\ntwo");
  });

  // Text in an entry is only ever text.
  it("never makes an element out of what somebody typed", () => {
    const p = shown("**<b>x</b>** <img src=x>\n- <script>1</script>");
    expect(p.querySelector("b, img, script")).toBeNull();
    expect(p.textContent).toContain("<img src=x>");
  });
});
