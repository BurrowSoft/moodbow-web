import { act, cleanup, render, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cases from "../../../content/contracts/crisis-typo-cases.json";
import type { CrisisKeywords } from "./crisis";

// The word check in the browser: the exact list at once, the typo rule when its part arrives. With
// the shared cases' made-up list in place of the real one.
const { typos, ...exact } = cases.contract as unknown as CrisisKeywords;
const EXACT = "purple elephant dances";
const TYPO = "purple elehpant dances";
const HARMLESS = "tall trees";

type Answer = { give: (part: unknown) => Promise<void>; fail: () => Promise<void> };
let asked: Answer[];
// Until everything that waits for the answer has run.
const settled = (answer: () => void) =>
  act(async () => {
    answer();
    await new Promise((done) => setTimeout(done));
  });
const fetchTypos = vi.fn(
  () =>
    new Promise((resolve, reject) => {
      asked.push({
        give: (part) => settled(() => resolve(part)),
        fail: () => settled(() => reject(new Error("offline"))),
      });
    }),
);
vi.mock("./typosFile", () => ({ fetchTypos: () => fetchTypos() }));
vi.mock("./keywords", () => ({ CRISIS_KEYWORDS: exact }));

let useWordCheck: typeof import("./useWordCheck").useWordCheck;
let flagsCrisis: typeof import("./crisis").flagsCrisis;
beforeEach(async () => {
  asked = [];
  vi.clearAllMocks();
  // The part is kept for the whole visit: each test starts a new one.
  vi.resetModules();
  ({ useWordCheck } = await import("./useWordCheck"));
  ({ flagsCrisis } = await import("./crisis"));
});
afterEach(cleanup);

const place = () => {
  const late = vi.fn();
  const hook = renderHook(() => useWordCheck());
  return { late, ...hook, says: (text: string) => hook.result.current.check((list) => flagsCrisis(text, list), late) };
};
const part = { version: exact.version, typos };

describe("useWordCheck", () => {
  it("an exact match is known at once; the typo rule's part is asked for once, when the place opens", () => {
    const { says, late } = place();
    expect(fetchTypos).toHaveBeenCalledTimes(1);
    expect(says(EXACT)).toBe(true);
    expect(says(HARMLESS)).toBe(false);
    expect(fetchTypos).toHaveBeenCalledTimes(1);
    expect(late).not.toHaveBeenCalled();
  });

  it("a mistake checked before the part is here: checked again when it arrives, nothing typed", async () => {
    const { says, late } = place();
    expect(says(TYPO)).toBe(false);
    expect(says(HARMLESS)).toBe(false);
    expect(late).not.toHaveBeenCalled();
    await asked[0].give(part);
    expect(late).toHaveBeenCalledTimes(1);
    // From now on at once, and the part isn't asked for again.
    expect(says(TYPO)).toBe(true);
    expect(says(HARMLESS)).toBe(false);
    expect(late).toHaveBeenCalledTimes(1);
    expect(fetchTypos).toHaveBeenCalledTimes(1);
  });

  it("an exact match isn't said twice when the part arrives", async () => {
    const { says, late } = place();
    expect(says(EXACT)).toBe(true);
    await asked[0].give(part);
    expect(late).not.toHaveBeenCalled();
  });

  it("the place is closed by then: nothing opens", async () => {
    const { says, late, unmount } = place();
    says(TYPO);
    unmount();
    await asked[0].give(part);
    expect(late).not.toHaveBeenCalled();
  });

  it("a failed load is silent, and the next check asks again, whatever its text", async () => {
    const { says, late } = place();
    await asked[0].fail();
    expect(fetchTypos).toHaveBeenCalledTimes(1);
    expect(says(TYPO)).toBe(false);
    expect(fetchTypos).toHaveBeenCalledTimes(2);
    await asked[1].fail();
    // The request says nothing about the words: an exact match and a harmless text ask alike.
    expect(says(EXACT)).toBe(true);
    expect(fetchTypos).toHaveBeenCalledTimes(3);
    await asked[2].fail();
    expect(says(HARMLESS)).toBe(false);
    expect(fetchTypos).toHaveBeenCalledTimes(4);
    await asked[3].give(part);
    // The mistake from before, once.
    expect(late).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["another version", { version: exact.version + 1, typos }],
    ["nothing in it", null],
  ])("%s: the exact list only", async (_, wrong) => {
    const { says, late } = place();
    says(TYPO);
    await asked[0].give(wrong);
    expect(late).not.toHaveBeenCalled();
    expect(says(TYPO)).toBe(false);
    expect(says(EXACT)).toBe(true);
  });

  it("while drawing: the server and the first drawing have the exact list, then the place is drawn again", async () => {
    const Shown = () => <p>{flagsCrisis(TYPO, useWordCheck().keywords) ? "help" : "no help"}</p>;
    expect(renderToString(<Shown />)).toBe("<p>no help</p>");
    const { container } = render(<Shown />);
    expect(container.textContent).toBe("no help");
    await asked[0].give(part);
    expect(container.textContent).toBe("help");
    // Another place, opened later: the server still draws it from the exact list.
    expect(renderToString(<Shown />)).toBe("<p>no help</p>");
  });
});
