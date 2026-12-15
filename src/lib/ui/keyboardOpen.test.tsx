import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTextField, useKeyboardOpen } from "./keyboardOpen";

// A phone's visual viewport, which jsdom doesn't have.
class FakeViewport extends EventTarget {
  width = 400;
  height = 800;
  scale = 1;
}
let vv: FakeViewport;
const setPhone = (coarse: boolean) => (window.matchMedia = vi.fn().mockReturnValue({ matches: coarse }) as unknown as typeof window.matchMedia);
const resize = (height: number, scale = 1) =>
  act(() => {
    vv.height = height;
    vv.scale = scale;
    vv.dispatchEvent(new Event("resize"));
  });

beforeEach(() => {
  vv = new FakeViewport();
  Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
  setPhone(true);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const field = (html: string) => {
  document.body.innerHTML = html;
  const el = document.body.firstElementChild as HTMLElement;
  act(() => el.focus());
  return el;
};

describe("useKeyboardOpen", () => {
  it("a phone, a text field focused and the viewport down by more than a quarter: open, until it has grown back", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useKeyboardOpen());
    const text = field("<textarea></textarea>");
    expect(result.current).toBe(false);
    resize(420);
    expect(result.current).toBe(true);
    // Focus gone, the keyboard still up: a tap on a button, before it's a click.
    act(() => text.blur());
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe(true);
    resize(500);
    expect(result.current).toBe(true);
    resize(800);
    expect(result.current).toBe(false);
  });

  it("focus leaves the field and comes straight back, the keyboard up all along: open throughout", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useKeyboardOpen());
    const text = field("<textarea></textarea>");
    resize(420);
    act(() => text.blur());
    act(() => vi.advanceTimersByTime(300));
    act(() => text.focus());
    expect(result.current).toBe(true);
    resize(800);
    expect(result.current).toBe(false);
    resize(420);
    expect(result.current).toBe(true);
  });

  it("turned as the keyboard goes: closed, and the lower height is the full one from then on", () => {
    const { result } = renderHook(() => useKeyboardOpen());
    const text = field("<textarea></textarea>");
    resize(420);
    act(() => text.blur());
    vv.width = 800;
    resize(400);
    expect(result.current).toBe(false);
    act(() => text.focus());
    expect(result.current).toBe(false);
    resize(180);
    expect(result.current).toBe(true);
  });

  it.each([
    ["portrait to landscape", [400, 800], 420, [800, 350], 180],
    ["landscape to portrait", [800, 350], 180, [400, 800], 420],
  ] as const)("turned with the keyboard up, %s: open; closed with the field still focused: closed, and the next time as usual", (_, before, typingBefore, after, typingAfter) => {
    vi.useFakeTimers();
    [vv.width, vv.height] = before;
    const { result } = renderHook(() => useKeyboardOpen());
    const text = field("<textarea></textarea>");
    resize(typingBefore);
    expect(result.current).toBe(true);
    vv.width = after[0];
    resize(typingAfter);
    expect(result.current).toBe(true);
    // Android's Back closes the keyboard and leaves the focus where it was.
    resize(after[1]);
    expect(result.current).toBe(false);
    act(() => text.blur());
    act(() => vi.runAllTimers());
    expect(result.current).toBe(false);
    act(() => text.focus());
    resize(typingAfter);
    expect(result.current).toBe(true);
  });

  it("the focus gone for a second and nothing grown back: closed, never open for good", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useKeyboardOpen());
    const text = field("<textarea></textarea>");
    resize(420);
    act(() => text.blur());
    act(() => vi.advanceTimersByTime(900));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toBe(false);
    act(() => text.focus());
    expect(result.current).toBe(false);
  });

  it("a hardware keyboard (focused, nothing shrinks) or pinch zoom (scale divides out): closed", () => {
    const { result } = renderHook(() => useKeyboardOpen());
    field('<input type="text">');
    resize(800);
    expect(result.current).toBe(false);
    resize(400, 2);
    expect(result.current).toBe(false);
  });

  it("not a text field (a button, a checkbox), or not a phone: closed", () => {
    const { result, unmount } = renderHook(() => useKeyboardOpen());
    field("<button>x</button>");
    resize(420);
    expect(result.current).toBe(false);
    unmount();
    setPhone(false);
    const desktop = renderHook(() => useKeyboardOpen());
    field("<textarea></textarea>");
    resize(420);
    expect(desktop.result.current).toBe(false);
  });
});

describe("isTextField", () => {
  it("text inputs and text areas, not checkboxes or buttons", () => {
    document.body.innerHTML = '<input type="email"><input type="checkbox"><textarea></textarea><button></button>';
    const [email, box, area, button] = [...document.body.children];
    expect([isTextField(email), isTextField(box), isTextField(area), isTextField(button), isTextField(null)]).toEqual([true, false, true, false, false]);
  });
});
