import { useSyncExternalStore } from "react";

// Whether a help card (SafetyCard) is open on the page, whoever opened it: a flagged save or a help button. While one is,
// nothing goes over it or takes it away (UX, 25 Dec): a question that comes by itself, as a save's answer, waits until it's
// closed. In this tab's memory only; nothing about it is sent or kept.
let open = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

// The card itself says so (SafetyCard's effect), and takes it back when it closes.
export function helpCardOpened(): () => void {
  open++;
  tell();
  return () => {
    open--;
    tell();
  };
}

export const helpCardShown = () => open > 0;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useHelpCardShown = () => useSyncExternalStore(subscribe, helpCardShown, () => false);
