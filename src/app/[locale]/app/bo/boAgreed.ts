"use client";

import { useSyncExternalStore } from "react";
import { localKey } from "@/lib/localData";

// Whether this person agreed to Bo's own text on Bo's screen, kept in this browser: a yes and
// nothing else, gone on a sign-out. What lets Bo run is the AI consent, which the server keeps and
// checks on every send; this only stops the text from showing twice before a first message.
// Where storage is blocked, the yes lasts until the page is loaded again.
const KIND = "bo-agreed";
const thisVisit = new Set<string>();
const listeners = new Set<() => void>();

function read(uid: string): boolean {
  if (thisVisit.has(uid)) return true;
  try {
    return localStorage.getItem(localKey(KIND, uid)) === "1";
  } catch {
    return false;
  }
}

export function keepBoAgreed(uid: string) {
  try {
    localStorage.setItem(localKey(KIND, uid), "1");
  } catch {
    thisVisit.add(uid);
  }
  for (const changed of listeners) changed();
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  return () => {
    listeners.delete(changed);
  };
}

// null on the server and at the first paint: not asked yet.
export function useBoAgreed(uid: string): boolean | null {
  return useSyncExternalStore<boolean | null>(subscribe, () => read(uid), () => null);
}
