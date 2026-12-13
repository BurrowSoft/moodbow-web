import { parseExtraTimes } from "@/lib/journal/extraReminders";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { ENTITLEMENT_COLUMNS, hasPlus, inPaymentGrace, parseEntitlement, trialAvailable, trialDaysLeft, type EntitlementRow, type PlusSource } from "./entitlements";

// What a page shows about Moodbow Plus (decision 246), from the person's own
// entitlements row (RLS: read own only). Pure apart from readPlusView.

export type PlusView =
  // No Plus: offered with the free week (trial) or, once it was used, without.
  | { kind: "free"; trial: boolean }
  // Plus, from whichever store; daysLeft only while the free week runs. paymentFailed: a Stripe
  // renewal failed and Plus is kept by the 7-day grace (041), so Me asks for the card. endsAt: a
  // pending cancel (042's cancel_at), so Me says when Plus ends and that it won't renew.
  | { kind: "plus"; source: PlusSource; daysLeft: number | null; until?: string; paymentFailed?: true; endsAt?: string }
  // A Stripe renewal failed and the grace is over: Plus is paused until the card is fixed.
  | { kind: "past_due" };

export function plusView(row: EntitlementRow | null, now = Date.now()): PlusView {
  if (row && hasPlus(row, now))
    return {
      kind: "plus",
      source: row.source,
      daysLeft: trialDaysLeft(row, now),
      ...(row.current_period_end ? { until: row.current_period_end } : {}),
      ...(inPaymentGrace(row, now) ? { paymentFailed: true as const } : {}),
      ...(row.cancel_at ? { endsAt: row.cancel_at } : {}),
    };
  if (row?.source === "stripe" && row.status === "past_due") return { kind: "past_due" };
  return { kind: "free", trial: trialAvailable(row) };
}

type Reader = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

// null when the row can't be read: the page then shows nothing about Plus at
// all (never an offer to someone who may already pay).
export async function readPlusView(supabase: Reader, uid: string): Promise<PlusView | null> {
  try {
    const { data, error } = await supabase.from("entitlements").select(ENTITLEMENT_COLUMNS).eq("user_id", uid).maybeSingle();
    return error ? null : plusView(parseEntitlement(data));
  } catch {
    return null;
  }
}

// Me → Daily reminder's more reminders (specs/plus-more-reminders.md): editable with Plus;
// otherwise Add another time is the lock, and times kept from an earlier Plus show locked
// (the phone doesn't send them; nothing is deleted). null: nothing about Plus (the flag off, or
// the row unreadable), not even the kept times.
export function extraReminders(view: PlusView | null, stored: unknown): { mode: { kind: "plus" } | { kind: "locked" }; times: string[] } | null {
  if (!view) return null;
  const times = parseExtraTimes(stored);
  if (view.kind === "plus") return { mode: { kind: "plus" }, times };
  return { mode: { kind: "locked" }, times };
}
