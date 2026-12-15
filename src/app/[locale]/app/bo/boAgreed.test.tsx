import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localKey, SIGN_OUT_TRACE_KINDS, wipeLocalKinds } from "@/lib/localData";
import { keepBoAgreed, useBoAgreed } from "./boAgreed";

const Shows = ({ uid }: { uid: string }) => <p data-testid="is">{String(useBoAgreed(uid))}</p>;
const is = () => screen.getByTestId("is").textContent;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Bo's text agreed to, in this browser", () => {
  it("kept per person, seen at once, and gone on a sign-out", () => {
    render(<Shows uid="u1" />);
    expect(is()).toBe("false");
    act(() => keepBoAgreed("u1"));
    expect(is()).toBe("true");
    expect(localStorage.getItem(localKey("bo-agreed", "u1"))).toBe("1");
    expect(localStorage.getItem(localKey("bo-agreed", "u2"))).toBeNull();
    wipeLocalKinds(localStorage, "u1", SIGN_OUT_TRACE_KINDS);
    expect(localStorage.getItem(localKey("bo-agreed", "u1"))).toBeNull();
  });

  it("storage blocked: the yes still lasts this visit, for that person only", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    render(<Shows uid="u3" />);
    expect(is()).toBe("false");
    act(() => keepBoAgreed("u3"));
    expect(is()).toBe("true");
    cleanup();
    render(<Shows uid="u4" />);
    expect(is()).toBe("false");
  });
});
