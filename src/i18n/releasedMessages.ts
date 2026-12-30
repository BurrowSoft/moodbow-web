import type { AbstractIntlMessages } from "next-intl";
import { conditionMet, type ConditionId } from "@/lib/conditions";

// Words for something that isn't out yet. The journal sends every message to the browser, so hiding a row on
// the page would still leave its words in the page's source: until the condition is met they're left out where the
// messages are loaded (request.ts).
export const WAITING_MESSAGES: readonly { until: ConditionId; namespace: string; keys: readonly string[] }[] = [
  { until: "app-paw-extras", namespace: "plus", keys: ["rowThemesOnly", "rowThemesFreePaws", "rowIcons"] },
];

export function releasedMessages(messages: AbstractIntlMessages, met: (id: ConditionId) => boolean = conditionMet): AbstractIntlMessages {
  const out = { ...messages };
  for (const { until, namespace, keys } of WAITING_MESSAGES) {
    const words = out[namespace];
    if (met(until) || typeof words !== "object") continue;
    out[namespace] = Object.fromEntries(Object.entries(words).filter(([k]) => !keys.includes(k)));
  }
  return out;
}
