"use client";

import { useEffect, useState } from "react";

// Whether a phone's on-screen keyboard is up (UX: the bottom tab bar hides
// while it is, as in the app). Browsers don't say so directly; a phone
// (coarse pointer) with a text field focused whose visual viewport has
// shrunk by more than a quarter is the reliable sign (iOS Safari and Android
// Chrome both shrink it for the keyboard). A hardware keyboard shrinks
// nothing, so the bar stays; pinch zoom is divided out (scale).
const TEXT_INPUTS = new Set(["text", "search", "email", "url", "tel", "password", "number", "date", "time"]);
const SHRUNK = 0.75;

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
    // The viewport's height without the keyboard: re-measured whenever it changes with no
    // text field focused (rotation, browser bars). Not as focus leaves one: the keyboard is still
    // up then, and if focus comes straight back it never goes, so nothing would put it right.
    let full = height();
    const update = () => setOpen(isTextField(document.activeElement) && height() < full * SHRUNK);
    const resized = () => {
      if (!isTextField(document.activeElement)) full = height();
      update();
    };
    // Focus leaves before the next one arrives: measure after it settles.
    const later = () => window.setTimeout(update, 0);
    vv.addEventListener("resize", resized);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    return () => {
      vv.removeEventListener("resize", resized);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return open;
}
