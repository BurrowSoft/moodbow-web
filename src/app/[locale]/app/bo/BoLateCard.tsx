"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { SafetyCard } from "@/components/SafetyCard";

// Bo's answer can come after they've left the chat, and the server may be the only one that flagged it. The card then opens
// over whichever page of the journal they're on, as in the app, whose Bo tab stays built behind the others (UX, 25 Dec).
// where: the country the server verified for that answer. In this tab's memory only, and only for the person who wrote.
type Late = { uid: string; where: string | null };
let late: Late | null = null;
const listeners = new Set<() => void>();
const set = (next: Late | null) => {
  late = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const boAnsweredLate = (uid: string, where: string | null) => set({ uid, where });

export function BoLateCard({ uid, country }: { uid: string; country: string | null | undefined }) {
  const answer = useSyncExternalStore(
    subscribe,
    () => late,
    () => null,
  );
  const close = useCallback(() => set(null), []);
  // Someone else has signed in since: it was never theirs to see, so it goes.
  const others = answer !== null && answer.uid !== uid;
  useEffect(() => {
    if (others) set(null);
  }, [others]);
  return answer && !others ? <SafetyCard country={country} where={answer.where} onClose={close} /> : null;
}
