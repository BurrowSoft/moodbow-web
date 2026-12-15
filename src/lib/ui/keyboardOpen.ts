"use client";

import { useEffect, useState } from "react";

// Whether a phone's on-screen keyboard is up (UX: the bottom tab bar hides
// while it is, as in the app). Browsers don't say so directly; a phone
// (coarse pointer) with a text field focused whose visual viewport has
// shrunk by more than a quarter is the reliable sign (iOS Safari and Android
// Chrome both shrink it for the keyboard). A hardware keyboard shrinks
// nothing, so the bar stays; pinch zoom is divided out (scale). Once up, it's up until the visual viewport has
// grown back, not until focus leaves the field: a tap on a button takes the focus first, and what's on the page only
// while typing would go, or move, before the tap is a click (Reviewer, 15 Dec). A phone's keyboard never outlives its
// field by long, though: a second after the focus left, with nothing grown back, what's visible is simply the full height.
const TEXT_INPUTS = new Set(["text", "search", "email", "url", "tel", "password", "number", "date", "time"]);
const SHRUNK = 0.75;
const GONE_AFTER_MS = 1000;

export function isTextField(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return TEXT_INPUTS.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable === true;
}

export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia?.("(pointer: coarse)").matches) return;
    const height = () => vv.height * vv.scale;
    const width = () => vv.width * vv.scale;
    // The viewport's height without the keyboard: re-measured whenever it changes with the
    // keyboard down and no text field focused (rotation, browser bars).
    let full = height();
    let wide = width();
    let up = false;
    const show = (next: boolean) => {
      up = next;
      setOpen(next);
    };
    const focused = () => {
      if (isTextField(document.activeElement) && height() < full * SHRUNK) show(true);
    };
    const resized = () => {
      const typing = isTextField(document.activeElement);
      // Turned: the old full height says nothing about this one. With a field focused the keyboard may be up, so the
      // height can't be measured; the width from before the turn is about right. Without, the keyboard is going.
      const turned = Math.abs(width() - wide) > wide * 0.1;
      if (turned && typing) full = wide;
      wide = width();
      show((typing || (up && !turned)) && height() < full * SHRUNK);
      if (!typing && !up) full = height();
    };
    let late: ReturnType<typeof setTimeout> | undefined;
    const left = () => {
      clearTimeout(late);
      late = setTimeout(() => {
        if (isTextField(document.activeElement)) return;
        show(false);
        full = height();
      }, GONE_AFTER_MS);
    };
    vv.addEventListener("resize", resized);
    document.addEventListener("focusin", focused);
    document.addEventListener("focusout", left);
    return () => {
      vv.removeEventListener("resize", resized);
      document.removeEventListener("focusin", focused);
      document.removeEventListener("focusout", left);
      clearTimeout(late);
    };
  }, []);
  return open;
}
