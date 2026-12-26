import { useSyncExternalStore } from "react";
import type { AiOffAnswer } from "@/app/api/ai-off/route";
import { SAVE_WAIT_MS, withTimeout } from "@/lib/ui/withTimeout";

// The change of AI on or off that's out in this tab, if any. Off is a plain request (api/ai-off), so nothing makes it
// wait its turn, and the page can be left at once. Until it's answered:
// - nothing here turns AI on (Me's switch, Insights' invitation, Bo's yes), so an on and an off can't overtake each other;
// - nothing here sends anything to the AI (Reflect, Your week, Bo): the server refuses that only once the off is saved.
// In this tab's memory only.
export type AiOff = { uid: string; withdrawalOnly: boolean; answer: Promise<AiOffAnswer> };
type Change = AiOff | "on" | null;
let out: Change = null;
const listeners = new Set<() => void>();
const set = (next: Change) => {
  out = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useAiChange = () => useSyncExternalStore<Change>(subscribe, () => out, () => null);

// The off this tab just saved, for a minute: Me reads the account first and then waits on Plus and Bo, so a page read
// before the off can still arrive after its answer. withdrawn: its withdrawal was recorded too. uid: whose it is, as
// signing out and in again is a page change in the same tab.
const JUST_SAVED_MS = 60_000;
let lastOff: { uid: string; at: number; withdrawn: boolean } | null = null;
export const aiOffJustSaved = (uid: string) => (lastOff?.uid === uid && performance.now() - lastOff.at < JUST_SAVED_MS ? lastOff : null);
// Called as an on is sent, not when it's answered: one whose answer is lost may still have been saved.
export const forgetAiOff = () => {
  lastOff = null;
};

// keepalive: it still arrives when the tab is closed or the page is left. No answer in SAVE_WAIT_MS is a failure, as a
// dropped connection.
async function ask(locale: string, withdrawalOnly: boolean): Promise<AiOffAnswer> {
  try {
    const res = await fetch("/api/ai-off", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale, withdrawalOnly }),
      signal: AbortSignal.timeout(SAVE_WAIT_MS),
    });
    return (await res.json()) as AiOffAnswer;
  } catch {
    return { ok: false };
  }
}

// Off; withdrawalOnly: AI is off already, only its withdrawal is still to be recorded. Me reads the answer (AiSettings).
export function sendAiOff(uid: string, locale: string, withdrawalOnly: boolean): void {
  const answer = ask(locale, withdrawalOnly);
  set({ uid, withdrawalOnly, answer });
  void answer.then((result) => {
    // AI is off also when only the withdrawal failed.
    if (result.ok || ("aiEnabled" in result && !result.aiEnabled)) lastOff = { uid, at: performance.now(), withdrawn: result.ok };
    set(null);
  });
}

// A server action that turns AI on from a page that can be left before it's answered (Bo's yes): an off sent meanwhile
// would overtake it, and AI would end up on. SAVE_WAIT_MS at most: a yes that's never answered mustn't keep their off
// from being sent.
export function whileTurningAiOn<T>(call: Promise<T>): Promise<T> {
  forgetAiOff();
  set("on");
  const over = () => set(null);
  void withTimeout(call, SAVE_WAIT_MS).then(over, over);
  return call;
}
