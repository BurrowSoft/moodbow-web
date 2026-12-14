import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import messages from "@/messages/en.json";
import { MeetBoFigure } from "./MeetBoFigure";

afterEach(cleanup);

// WCAG 2.2.2 (UX's ruling, 14 Dec): Bo moves on its own, so a button pauses it. The label flips, with no
// aria-pressed; paused, Bo rests on Good; with reduced motion Bo is still and the button hidden.
describe("Meet Bo's pause button", () => {
  const h = messages.home;
  const renderFigure = () => render(<MeetBoFigure alt={h.meetBoAlt} pauseLabel={h.meetBoPause} playLabel={h.meetBoPlay} />);

  it("starts playing; each press flips the state and the label, with no aria-pressed", () => {
    renderFigure();
    const bo = screen.getByRole("img", { name: h.meetBoAlt });
    const button = screen.getByRole("button", { name: h.meetBoPause });
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(bo.classList.contains("mb-still")).toBe(false);
    fireEvent.click(button);
    expect(button).toHaveAccessibleName(h.meetBoPlay);
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(bo.classList.contains("mb-still")).toBe(true);
    fireEvent.click(button);
    expect(button).toHaveAccessibleName(h.meetBoPause);
    expect(bo.classList.contains("mb-still")).toBe(false);
  });

  it("a 48 px round button, a real button, hidden with reduced motion; its icon is decorative", () => {
    renderFigure();
    const button = screen.getByTestId("meet-bo-toggle");
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "button");
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["size-12", "rounded-full", "text-muted", "motion-reduce:hidden"]));
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

// The motion lives in globals.css: every Meet Bo animation only with no reduced-motion preference, and the
// pause rule after the rest of them, so it wins.
describe("Meet Bo's motion styles", () => {
  const css = readFileSync(path.join(process.cwd(), "src", "app", "globals.css"), "utf8").replace(/\r\n/g, "\n");
  const start = css.indexOf("@media (prefers-reduced-motion: no-preference) {\n  .meet-bo");
  const block = css.slice(start, css.indexOf("\n}\n", start));

  it("every .meet-bo animation sits inside the no-preference block", () => {
    expect(start).toBeGreaterThan(-1);
    const outside = css.slice(0, start) + css.slice(start + block.length);
    expect(outside.match(/\.meet-bo[^{]*\{[^}]*animation/g)).toBeNull();
    expect(block.match(/animation:\s*mb-/g)?.length).toBeGreaterThanOrEqual(20);
  });

  it("paused, nothing animates, and that rule comes last", () => {
    const still = block.indexOf(".meet-bo.mb-still,\n  .meet-bo.mb-still * { animation: none; }");
    expect(still).toBeGreaterThan(-1);
    expect(block.slice(still).match(/animation:\s*mb-/g)).toBeNull();
  });
});
